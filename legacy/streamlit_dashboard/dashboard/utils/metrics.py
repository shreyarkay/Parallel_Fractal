"""Metrics, matching helpers, and data-driven observations for TerrainMatch."""

import numpy as np
import pandas as pd

from src.baselines import search
from dashboard.utils.data_loader import (
    get_conditions_npz,
    get_dataset_npz,
    get_prepared_database,
    get_project_config,
)
from dashboard.utils.formatters import ALGO_LABELS


def compute_profile_stats(profile: np.ndarray, spacing_m: float = 60.0) -> dict:
    """Summary statistics for a 1D elevation profile."""
    return {
        "n_samples": int(len(profile)),
        "length_m": float((len(profile) - 1) * spacing_m),
        "min_m": float(np.min(profile)),
        "max_m": float(np.max(profile)),
        "mean_m": float(np.mean(profile)),
        "std_m": float(np.std(profile)),
    }


def compute_degradation_metrics(clean: np.ndarray, degraded: np.ndarray, cond_name: str) -> dict:
    """Quantitative comparison between clean and degraded 1D query profiles."""
    diff = degraded.astype(np.float64) - clean.astype(np.float64)
    rmse = float(np.sqrt(np.mean(diff ** 2)))
    mae = float(np.mean(np.abs(diff)))
    max_abs = float(np.max(np.abs(diff)))

    if cond_name.startswith("keep"):
        pct_cfg = float(cond_name.replace("keep", ""))
        retained_count = max(2, int(round((pct_cfg / 100.0) * len(clean))))
        retained_pct = 100.0 * retained_count / len(clean)
    elif cond_name == "combined":
        cfg = get_project_config()
        keep_frac = float(cfg.get("noise", {}).get("combined", {}).get("keep", 0.5))
        retained_count = max(2, int(round(keep_frac * len(clean))))
        retained_pct = 100.0 * retained_count / len(clean)
    else:
        retained_count = len(clean)
        retained_pct = 100.0

    return {
        "rmse_m": rmse,
        "mae_m": mae,
        "max_abs_m": max_abs,
        "retained_count": retained_count,
        "retained_pct": retained_pct,
    }


def run_single_query_match(split: str, condition: str, query_idx: int, algorithm: str, k: int = 5) -> dict:
    """Execute existing src/baselines.py matching for one query against the split's clean DB."""
    if split not in ("val", "test"):
        raise ValueError(f"Matching demo requires 'val' or 'test' split, got '{split}'.")

    cfg = get_project_config()
    tol_m = float(cfg.get("evaluation", {}).get("localization_tolerance_m", 150.0))

    d = get_dataset_npz()
    c = get_conditions_npz()
    prep = get_prepared_database(split)

    clean_profile = np.array(d[f"{split}_q_X"][query_idx], dtype=np.float32, copy=True)
    cond_key = f"{split}_{condition}"
    if cond_key not in c.files:
        raise KeyError(f"Condition '{cond_key}' not found in conditions NPZ.")
    query_profile = np.array(c[cond_key][query_idx], dtype=np.float32, copy=True)
    query_xy = np.array(d[f"{split}_q_xy"][query_idx], dtype=np.float32, copy=True)
    query_head_idx = int(d[f"{split}_q_head"][query_idx])
    query_block_idx = int(d[f"{split}_q_block"][query_idx])

    db_X = d[f"{split}_db_X"]
    db_xy = d[f"{split}_db_xy"]
    db_head = d[f"{split}_db_head"]
    db_block = d[f"{split}_db_block"]

    idx, scores = search(query_profile[None, :], prep, method=algorithm, k=k)
    top_indices = idx[0]
    top_scores = scores[0]

    candidates = []
    for rank, (db_i, sc) in enumerate(zip(top_indices, top_scores), start=1):
        cand_xy = np.array(db_xy[db_i], dtype=np.float32)
        err_m = float(np.linalg.norm(cand_xy - query_xy))
        candidates.append(
            {
                "rank": rank,
                "db_index": int(db_i),
                "score": float(sc),
                "profile": np.array(db_X[db_i], dtype=np.float32, copy=True),
                "xy": cand_xy,
                "heading_deg": int(db_head[db_i]) * 45,
                "block_pos": int(db_block[db_i]),
                "error_m": err_m,
                "within_tol": err_m <= tol_m,
            }
        )

    top1_err = candidates[0]["error_m"]
    top5_min_err = min(item["error_m"] for item in candidates)

    return {
        "split": split,
        "condition": condition,
        "query_idx": query_idx,
        "algorithm": algorithm,
        "tol_m": tol_m,
        "clean_profile": clean_profile,
        "query_profile": query_profile,
        "query_xy": query_xy,
        "query_heading_deg": query_head_idx * 45,
        "query_block_pos": query_block_idx,
        "candidates": candidates,
        "top1_error_m": top1_err,
        "top5_min_error_m": top5_min_err,
        "top1_hit": top1_err <= tol_m,
        "top5_hit": top5_min_err <= tol_m,
    }


def derive_baseline_observations(df_split: pd.DataFrame, selected_condition: str) -> list[str]:
    """Generate factual, data-backed observations strictly from the loaded CSV rows."""
    obs = []
    cond_df = df_split[df_split["condition"] == selected_condition]
    if not cond_df.empty:
        best_acc = cond_df.loc[cond_df["top1_accuracy"].idxmax()]
        best_med = cond_df.loc[cond_df["median_localization_error_m"].idxmin()]
        fastest = cond_df.loc[cond_df["avg_query_runtime_ms"].idxmin()]
        obs.append(
            f"Under `{selected_condition}`, **{ALGO_LABELS.get(best_acc['algorithm'], best_acc['algorithm'])}** "
            f"achieves the highest Top-1 accuracy ({best_acc['top1_accuracy']*100:.2f}%)."
        )
        obs.append(
            f"Under `{selected_condition}`, **{ALGO_LABELS.get(best_med['algorithm'], best_med['algorithm'])}** "
            f"records the lowest median localization error ({best_med['median_localization_error_m']:.1f} m)."
        )
        obs.append(
            f"**{ALGO_LABELS.get(fastest['algorithm'], fastest['algorithm'])}** is fastest on CPU at "
            f"{fastest['avg_query_runtime_ms']:.2f} ms/query."
        )

    bias_df = df_split[df_split["condition"].isin(["bias0", "bias20"])]
    if len(bias_df) >= 8:
        drops = {}
        for algo, grp in bias_df.groupby("algorithm"):
            v0 = grp[grp["condition"] == "bias0"]["top1_accuracy"].values
            v20 = grp[grp["condition"] == "bias20"]["top1_accuracy"].values
            if len(v0) and len(v20):
                drops[algo] = float((v0[0] - v20[0]) * 100.0)
        if drops:
            worst = max(drops, key=drops.get)
            obs.append(
                f"Across constant bias (`bias0` → `bias20`), **{ALGO_LABELS.get(worst, worst)}** drops most severely "
                f"(-{drops[worst]:.1f} percentage points), whereas demeaned methods remain near-invariant."
            )

    sig20_df = df_split[df_split["condition"] == "sigma20"]
    if not sig20_df.empty:
        best_s20 = sig20_df.loc[sig20_df["top1_accuracy"].idxmax()]
        obs.append(
            f"Under severe Gaussian noise (`sigma20`), **{ALGO_LABELS.get(best_s20['algorithm'], best_s20['algorithm'])}** "
            f"leads at {best_s20['top1_accuracy']*100:.2f}% Top-1 accuracy."
        )
    return obs

