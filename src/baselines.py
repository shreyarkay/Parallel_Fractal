"""Conventional terrain-profile matching baselines (Raw MSE, Demeaned MSE, NCC, Demeaned MAD)."""

import argparse
import os
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch

try:
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config

METHODS = ("mse_raw", "mse_demean", "ncc", "mad_demean")
EPS = 1e-8
KMAX = 5
DEFAULT_Q_CHUNK = 250
DEFAULT_DB_CHUNK = 32768


def detrended_std(X: np.ndarray) -> np.ndarray:
    """Profile roughness ignoring overall linear slope."""
    n = X.shape[1]
    t = np.arange(n, dtype=np.float64) - (n - 1) / 2.0
    slope = (X * t).sum(1) / (t ** 2).sum()
    resid = X - X.mean(1, keepdims=True) - slope[:, None] * t
    return resid.std(1)


def _safe_l2_normalize(Xc: torch.Tensor, eps: float = EPS) -> torch.Tensor:
    """L2-normalize rows safely; constant/near-constant rows map to zero vector (NCC=0)."""
    norms = Xc.norm(dim=1, keepdim=True)
    safe_norms = norms.clamp(min=eps)
    out = Xc / safe_norms
    return torch.where(norms > eps, out, torch.zeros_like(out))


def prepare_db(DB: np.ndarray, eps: float = EPS, device: str | torch.device | None = None) -> dict:
    """Precompute reusable reference database representations (called once per split).
    `device` (optional) places the tensors on a GPU; search() follows the database device."""
    D64 = torch.from_numpy(np.ascontiguousarray(DB, dtype=np.float64))
    if device is not None:
        D64 = D64.to(device)
    Dc64 = D64 - D64.mean(dim=1, keepdim=True)
    Dcu64 = _safe_l2_normalize(Dc64, eps=eps)
    Dc32 = Dc64.float()
    return {
        "n_db": int(D64.shape[0]),
        "n_samples": int(D64.shape[1]),
        "D64": D64,
        "Dn64": (D64 ** 2).sum(dim=1),
        "Dc64": Dc64,
        "Dcn64": (Dc64 ** 2).sum(dim=1),
        "Dcu64": Dcu64,
        "Dc32": Dc32,
    }


def _merge_topk(
    best_vals: torch.Tensor | None,
    best_idx: torch.Tensor | None,
    chunk_vals: torch.Tensor,
    chunk_idx: torch.Tensor,
    k: int,
    largest: bool,
) -> tuple[torch.Tensor, torch.Tensor]:
    if best_vals is None or best_idx is None:
        return chunk_vals, chunk_idx
    cat_vals = torch.cat([best_vals, chunk_vals], dim=1)
    cat_idx = torch.cat([best_idx, chunk_idx], dim=1)
    top_vals, pos = cat_vals.topk(k, dim=1, largest=largest)
    top_idx = cat_idx.gather(1, pos)
    return top_vals, top_idx


def search(
    Q: np.ndarray,
    prep: dict,
    method: str,
    k: int = KMAX,
    q_chunk: int = DEFAULT_Q_CHUNK,
    db_chunk: int = DEFAULT_DB_CHUNK,
    eps: float = EPS,
) -> tuple[np.ndarray, np.ndarray]:
    """Retrieve Top-k database indices and scores for all queries Q using chunked matrix ops."""
    if method not in METHODS:
        raise ValueError(f"Unknown method '{method}'. Expected one of {METHODS}.")
    if k <= 0 or k > prep["n_db"]:
        raise ValueError(f"k={k} must be in [1, {prep['n_db']}].")

    Qt64 = torch.from_numpy(np.ascontiguousarray(Q, dtype=np.float64)).to(prep["D64"].device)
    n_samples = float(prep["n_samples"])
    n_db = prep["n_db"]
    largest = method == "ncc"

    all_idx = []
    all_scores = []

    for i in range(0, len(Qt64), q_chunk):
        q = Qt64[i : i + q_chunk]
        if method == "mse_raw":
            qn = (q ** 2).sum(dim=1, keepdim=True)
        elif method == "mse_demean":
            qc = q - q.mean(dim=1, keepdim=True)
            qcn = (qc ** 2).sum(dim=1, keepdim=True)
        elif method == "ncc":
            qc = q - q.mean(dim=1, keepdim=True)
            qu = _safe_l2_normalize(qc, eps=eps)
        else:  # mad_demean
            qc32 = (q - q.mean(dim=1, keepdim=True)).float()

        best_vals, best_idx = None, None
        for j in range(0, n_db, db_chunk):
            j_end = min(j + db_chunk, n_db)
            if method == "mse_raw":
                scores = (qn - 2.0 * (q @ prep["D64"][j:j_end].T) + prep["Dn64"][j:j_end][None, :]) / n_samples
                scores = scores.clamp(min=0.0)
            elif method == "mse_demean":
                scores = (qcn - 2.0 * (qc @ prep["Dc64"][j:j_end].T) + prep["Dcn64"][j:j_end][None, :]) / n_samples
                scores = scores.clamp(min=0.0)
            elif method == "ncc":
                scores = qu @ prep["Dcu64"][j:j_end].T
            else:  # mad_demean (Mean Absolute Difference, not median absolute deviation)
                scores = torch.cdist(qc32, prep["Dc32"][j:j_end], p=1) / n_samples

            vals, idx = scores.topk(min(k, j_end - j), dim=1, largest=largest)
            idx = idx + j
            best_vals, best_idx = _merge_topk(best_vals, best_idx, vals, idx, k=k, largest=largest)

        all_scores.append(best_vals.cpu())
        all_idx.append(best_idx.cpu())

    return torch.cat(all_idx, dim=0).numpy(), torch.cat(all_scores, dim=0).numpy()


def compute_metrics(
    idx: np.ndarray,
    q_xy: np.ndarray,
    db_xy: np.ndarray,
    tol_m: float,
    bins: dict[str, np.ndarray],
) -> dict:
    """Compute retrieval accuracies and Euclidean geographic localization error metrics (m)."""
    d_all = np.linalg.norm(db_xy[idx] - q_xy[:, None, :], axis=2)  # (n_q, k) in metres
    err = d_all[:, 0]
    hit1 = err <= tol_m
    res = {
        "top1_accuracy": float(hit1.mean()),
        "top5_accuracy": float((d_all.min(axis=1) <= tol_m).mean()),
        "mean_localization_error_m": float(err.mean()),
        "median_localization_error_m": float(np.median(err)),
        "rmse_localization_error_m": float(np.sqrt((err ** 2).mean())),
        "p90_localization_error_m": float(np.percentile(err, 90)),
    }
    for name, mask in bins.items():
        res[f"top1_{name}"] = float(hit1[mask].mean()) if mask.any() else float("nan")
    return res


def evaluate_split(
    split: str,
    cfg: dict,
    q_chunk: int = DEFAULT_Q_CHUNK,
    db_chunk: int = DEFAULT_DB_CHUNK,
    max_queries: int | None = None,
) -> pd.DataFrame:
    """Evaluate all four conventional algorithms across all conditions for a split ('val' or 'test')."""
    name = cfg["main_dataset"]
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    results_dir = PROJECT_ROOT / cfg["paths"]["results_dir"]
    tol_m = float(cfg.get("evaluation", {}).get("localization_tolerance_m", 150.0))

    d = np.load(proc_dir / f"{name}_dataset.npz")
    c = np.load(proc_dir / f"{name}_conditions.npz")

    DB = d[f"{split}_db_X"]
    DBxy = d[f"{split}_db_xy"]
    Q_clean = d[f"{split}_q_X"]
    Qxy = d[f"{split}_q_xy"]

    n_q = len(Q_clean) if max_queries is None else min(max_queries, len(Q_clean))
    Qxy = Qxy[:n_q]

    t_prep0 = time.perf_counter()
    prep = prepare_db(DB)
    prep_time_s = time.perf_counter() - t_prep0

    rough = detrended_std(Q_clean[:n_q])
    t1, t2 = np.percentile(rough, [33.3, 66.7])
    bins = {
        "flat": rough <= t1,
        "moderate": (rough > t1) & (rough <= t2),
        "rugged": rough > t2,
    }
    print(f"[{split}] DB={len(DB)} queries={n_q} prep_time={prep_time_s:.2f}s tertiles=({t1:.1f}, {t2:.1f}) m")

    cond_keys = [k for k in c.files if k.startswith(f"{split}_")]
    rows = []
    for cond_key in cond_keys:
        cond_name = cond_key[len(split) + 1 :]
        Q = c[cond_key][:n_q]
        for method in METHODS:
            t0 = time.perf_counter()
            idx, _ = search(Q, prep, method=method, k=KMAX, q_chunk=q_chunk, db_chunk=db_chunk)
            dt = time.perf_counter() - t0
            metrics = compute_metrics(idx, Qxy, DBxy, tol_m=tol_m, bins=bins)
            row = {
                "split": split,
                "condition": cond_name,
                "algorithm": method,
                "n_queries": n_q,
                "db_size": len(DB),
                "tol_m": tol_m,
                **metrics,
                "total_runtime_s": dt,
                "avg_query_runtime_ms": (dt / n_q) * 1000.0,
                "db_prep_time_s": prep_time_s,
            }
            rows.append(row)
            print(
                f"  {split:4s} {cond_name:9s} {method:10s} "
                f"top1={row['top1_accuracy']:.4f} top5={row['top5_accuracy']:.4f} "
                f"med={row['median_localization_error_m']:6.1f}m ({dt:.2f}s)"
            )

    df = pd.DataFrame(rows)
    results_dir.mkdir(parents=True, exist_ok=True)
    out_csv = results_dir / f"baseline_{split}.csv"
    df.to_csv(out_csv, index=False)
    print(f"Saved {out_csv} ({len(df)} rows)")
    return df


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate conventional DEM profile matching baselines.")
    parser.add_argument("--splits", nargs="+", default=["val", "test"], choices=["val", "test"])
    parser.add_argument("--q-chunk", type=int, default=DEFAULT_Q_CHUNK)
    parser.add_argument("--db-chunk", type=int, default=DEFAULT_DB_CHUNK)
    parser.add_argument("--max-queries", type=int, default=None)
    args = parser.parse_args()

    # Use all logical CPU cores for faster torch matrix/cdist operations
    cpu_cnt = os.cpu_count()
    if cpu_cnt and cpu_cnt > 0:
        torch.set_num_threads(cpu_cnt)

    cfg = load_project_config()
    for split in args.splits:
        evaluate_split(split, cfg, q_chunk=args.q_chunk, db_chunk=args.db_chunk, max_queries=args.max_queries)


if __name__ == "__main__":
    main()
