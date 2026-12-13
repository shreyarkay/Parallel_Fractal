"""Evaluate trained encoders on the val/test splits under all 18 measurement conditions.

    python src/evaluate_cnn.py                       # every run in results/runs/, val + test, GPU if present
    python src/evaluate_cnn.py --runs contrastive supervised --device cpu --timing

Metrics are computed with src.baselines.compute_metrics on the same queries, the same database, the
same roughness tertiles and the same 150 m tolerance as the conventional baselines, so rows in
results/cnn_{split}.csv are directly comparable with results/baseline_{split}.csv.

Also evaluated: a hybrid that re-ranks the CNN's top-K shortlist with demeaned MSE ("cnn+rerank").

With --timing the encoder is benchmarked on CPU: database indexing time, per-query embedding + search
latency, parameter count and checkpoint size. Per-query predictions (top-5 indices, top-1 error,
spatial-ambiguity margin) are written to results/predictions/ for the application.
"""

from __future__ import annotations

import argparse
import json
import os
import time

import numpy as np
import pandas as pd
import torch

try:
    from baselines import compute_metrics, detrended_std
    from cnn_utils import cosine_topk, count_parameters, embed, get_device, load_checkpoint, runs_dir
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.baselines import compute_metrics, detrended_std
    from src.cnn_utils import cosine_topk, count_parameters, embed, get_device, load_checkpoint, runs_dir
    from src.dem_utils import PROJECT_ROOT, load_project_config

SHORTLIST = 50          # candidates kept per query (for re-ranking and the ambiguity margin)
RERANK_K = 20           # hybrid: demeaned-MSE re-ranking of the top-20 CNN candidates
AMBIGUITY_M = 300.0     # competitor must lie farther than this from the top-1 location


def roughness_bins(Q_clean: np.ndarray) -> dict[str, np.ndarray]:
    rough = detrended_std(Q_clean)
    t1, t2 = np.percentile(rough, [33.3, 66.7])
    return {"flat": rough <= t1, "moderate": (rough > t1) & (rough <= t2), "rugged": rough > t2}


def ambiguity_margin(idx: np.ndarray, scores: np.ndarray, db_xy: np.ndarray, higher_better: bool) -> np.ndarray:
    """Score gap between the top-1 candidate and the best candidate > AMBIGUITY_M away from it.
    Large margin = unambiguous fix. Normalised by the top-1 score scale for distance metrics."""
    top_xy = db_xy[idx[:, 0]]
    far = np.linalg.norm(db_xy[idx] - top_xy[:, None, :], axis=2) > AMBIGUITY_M
    first_far = np.where(far.any(1), far.argmax(1), idx.shape[1] - 1)
    rival = scores[np.arange(len(idx)), first_far]
    top = scores[:, 0]
    if higher_better:
        return top - rival
    return (rival - top) / (np.abs(rival) + 1e-6)          # relative distance gap in [0, 1]


def rerank_demeaned_mse(Q: np.ndarray, db_X: np.ndarray, cand: np.ndarray, k: int) -> tuple[np.ndarray, np.ndarray]:
    c = cand[:, :k]
    D = db_X[c]                                           # (n, k, 64)
    Qc = Q - Q.mean(1, keepdims=True)
    Dc = D - D.mean(2, keepdims=True)
    mse = ((Dc - Qc[:, None, :]) ** 2).mean(2)
    order = np.argsort(mse, axis=1, kind="stable")
    return np.take_along_axis(c, order, 1), np.take_along_axis(mse, order, 1)


def benchmark_cpu(model, features: str, db_X: np.ndarray, Q: np.ndarray, ck_path) -> dict:
    """CPU-only timing with all logical cores (same setting as src/baselines.py)."""
    cpu = torch.device("cpu")
    m = model.to(cpu)
    torch.set_num_threads(os.cpu_count() or 1)
    embed(m, db_X[:2048], features, cpu)                  # warm-up
    t0 = time.perf_counter()
    db = embed(m, db_X, features, cpu)
    index_s = time.perf_counter() - t0
    t0 = time.perf_counter()
    q = embed(m, Q, features, cpu)
    embed_s = time.perf_counter() - t0
    t0 = time.perf_counter()
    cosine_topk(q, db, k=5)
    search_s = time.perf_counter() - t0
    single = []
    for i in range(50):                                   # one query at a time, as on a vehicle
        t0 = time.perf_counter()
        cosine_topk(embed(m, Q[i:i + 1], features, cpu), db, k=5)
        single.append(time.perf_counter() - t0)
    return {
        "db_prep_time_s": index_s,
        "avg_query_runtime_ms": (embed_s + search_s) / len(Q) * 1000.0,
        "embed_ms_per_query": embed_s / len(Q) * 1000.0,
        "search_ms_per_query": search_s / len(Q) * 1000.0,
        "single_query_latency_ms": float(np.median(single) * 1000.0),
        "n_params": count_parameters(m),
        "checkpoint_mb": os.path.getsize(ck_path) / 2 ** 20,
        "db_index_mb": db.numel() * 4 / 2 ** 20,
    }


def evaluate_run(run: str, splits: list[str], device: torch.device, timing: bool, save_predictions: bool) -> list[dict]:
    pcfg = load_project_config()
    proc = PROJECT_ROOT / pcfg["paths"]["processed_data_dir"]
    name = pcfg["main_dataset"]
    tol = float(pcfg["evaluation"]["localization_tolerance_m"])
    d = np.load(proc / f"{name}_dataset.npz")
    c = np.load(proc / f"{name}_conditions.npz")
    ck_path = runs_dir() / run / "model.pt"
    model, ck = load_checkpoint(ck_path, device)
    feats = ck["config"]["features"]
    pred_dir = PROJECT_ROOT / "results" / "predictions"
    pred_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for split in splits:
        db_X, db_xy = d[f"{split}_db_X"], d[f"{split}_db_xy"]
        q_xy = d[f"{split}_q_xy"]
        bins = roughness_bins(d[f"{split}_q_X"])
        t0 = time.perf_counter()
        db = embed(model, db_X, feats, device)
        gpu_index_s = time.perf_counter() - t0
        timing_info = benchmark_cpu(model, feats, db_X, d[f"{split}_q_X"], ck_path) if timing else {}
        model.to(device)
        preds = {}
        for key in [k for k in c.files if k.startswith(f"{split}_")]:
            cond = key[len(split) + 1:]
            Q = c[key]
            t0 = time.perf_counter()
            idx, sc = cosine_topk(embed(model, Q, feats, device), db, k=SHORTLIST)
            dt = time.perf_counter() - t0
            variants = {f"cnn_{run}": (idx, sc, True, 0.0)}
            if run.startswith("contrastive"):
                t1 = time.perf_counter()
                ridx, rsc = rerank_demeaned_mse(Q, db_X, idx, RERANK_K)
                rr_ms = (time.perf_counter() - t1) / len(Q) * 1000.0
                variants[f"cnn_{run}+rerank"] = (ridx, rsc, False, rr_ms)
            for alg, (I, S, hb, extra_ms) in variants.items():
                m = compute_metrics(I[:, :5], q_xy, db_xy, tol_m=tol, bins=bins)
                row = {"split": split, "condition": cond, "algorithm": alg, "n_queries": len(Q),
                       "db_size": len(db_X), "tol_m": tol, **m, "total_runtime_s": dt,
                       "avg_query_runtime_ms": dt / len(Q) * 1000.0, "db_prep_time_s": gpu_index_s,
                       "eval_device": str(device), "checkpoint_step": ck["step"]}
                row.update(timing_info)
                if extra_ms:
                    row["avg_query_runtime_ms"] += extra_ms
                    if "single_query_latency_ms" in row:
                        row["single_query_latency_ms"] += extra_ms
                rows.append(row)
                if save_predictions:
                    err = np.linalg.norm(db_xy[I[:, 0]] - q_xy, axis=1)
                    preds[f"{alg}|{cond}|idx"] = I[:, :5].astype(np.int32)
                    preds[f"{alg}|{cond}|err"] = err.astype(np.float32)
                    preds[f"{alg}|{cond}|margin"] = ambiguity_margin(I, S, db_xy, hb).astype(np.float32)
            print(f"  {run:24s} {split:4s} {cond:9s} top1={rows[-len(variants)]['top1_accuracy']:.4f}", flush=True)
        if save_predictions:
            np.savez_compressed(pred_dir / f"{split}_cnn_{run}.npz", **preds)
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--runs", nargs="*", default=None)
    ap.add_argument("--splits", nargs="+", default=["val", "test"])
    ap.add_argument("--device", default=None)
    ap.add_argument("--timing", action="store_true", help="benchmark main models on CPU")
    args = ap.parse_args()
    runs = args.runs or sorted(p.name for p in runs_dir().iterdir() if (p / "model.pt").is_file())
    device = get_device(args.device)
    main_runs = {"contrastive", "supervised", "contrastive_alt", "supervised_alt"}
    all_rows = []
    for run in runs:
        print(f"evaluating {run} on {device}")
        all_rows += evaluate_run(run, args.splits, device, timing=args.timing and run in main_runs,
                                 save_predictions=run in main_runs)
    df = pd.DataFrame(all_rows)
    out_dir = PROJECT_ROOT / "results"
    for split in args.splits:
        part = df[df.split == split]
        main_part = part[part.algorithm.str.replace("+rerank", "", regex=False).isin([f"cnn_{r}" for r in main_runs])]
        abl_part = part[~part.index.isin(main_part.index)]
        for frame, fname in ((main_part, f"cnn_{split}.csv"), (abl_part, f"ablation_{split}.csv")):
            if frame.empty:
                continue
            path = out_dir / fname
            if path.is_file():                           # merge with rows from runs not re-evaluated now
                old = pd.read_csv(path)
                old = old[~old.algorithm.isin(frame.algorithm.unique())]
                frame = pd.concat([old, frame], ignore_index=True)
            frame.to_csv(path, index=False)
            print(f"saved {path} ({len(frame)} rows)")


if __name__ == "__main__":
    main()
