"""Per-query predictions of the four conventional baselines (for failure analysis and the app).

    python src/baseline_predictions.py [--splits test] [--device cuda]

Uses src.baselines.search unchanged (optionally on GPU) with a 50-candidate shortlist so the
spatial-ambiguity margin can be computed exactly as for the CNNs. Aggregate metrics stay in
results/baseline_{split}.csv (CPU timings); this script only writes results/predictions/.
"""

from __future__ import annotations

import argparse

import numpy as np
import torch

try:
    from baselines import METHODS, prepare_db, search
    from dem_utils import PROJECT_ROOT, load_project_config
    from evaluate_cnn import SHORTLIST, ambiguity_margin
except ImportError:
    from src.baselines import METHODS, prepare_db, search
    from src.dem_utils import PROJECT_ROOT, load_project_config
    from src.evaluate_cnn import SHORTLIST, ambiguity_margin


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--splits", nargs="+", default=["test"])
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    args = ap.parse_args()
    cfg = load_project_config()
    proc = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    d = np.load(proc / f"{cfg['main_dataset']}_dataset.npz")
    c = np.load(proc / f"{cfg['main_dataset']}_conditions.npz")
    out = PROJECT_ROOT / "results" / "predictions"
    out.mkdir(parents=True, exist_ok=True)
    for split in args.splits:
        prep = prepare_db(d[f"{split}_db_X"], device=args.device)
        db_xy, q_xy = d[f"{split}_db_xy"], d[f"{split}_q_xy"]
        for method in METHODS:
            preds = {}
            for key in [k for k in c.files if k.startswith(f"{split}_")]:
                cond = key[len(split) + 1:]
                idx, sc = search(c[key], prep, method=method, k=SHORTLIST, q_chunk=500)
                err = np.linalg.norm(db_xy[idx[:, 0]] - q_xy, axis=1)
                preds[f"{method}|{cond}|idx"] = idx[:, :5].astype(np.int32)
                preds[f"{method}|{cond}|err"] = err.astype(np.float32)
                preds[f"{method}|{cond}|margin"] = ambiguity_margin(idx, sc, db_xy, method == "ncc").astype(np.float32)
                print(f"{split} {method:10s} {cond:9s} top1={(err <= 150).mean():.4f}", flush=True)
            np.savez_compressed(out / f"{split}_{method}.npz", **preds)


if __name__ == "__main__":
    main()
