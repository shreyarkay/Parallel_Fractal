"""2-D UMAP projection of learned profile embeddings (for the Model page of the application).

    python src/embedding_projection.py [--run contrastive_alt] [--n 6000]

Samples reference profiles from the test database, embeds them with a trained encoder and projects the
embeddings to 2-D with UMAP (cosine metric). Writes results/embedding_projection.json.
"""

from __future__ import annotations

import argparse
import json

import numpy as np
import torch

try:
    from baselines import detrended_std
    from cnn_utils import embed, get_device, load_checkpoint, runs_dir
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.baselines import detrended_std
    from src.cnn_utils import embed, get_device, load_checkpoint, runs_dir
    from src.dem_utils import PROJECT_ROOT, load_project_config


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="contrastive_alt")
    ap.add_argument("--n", type=int, default=6000)
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()
    import umap

    cfg = load_project_config()
    d = np.load(PROJECT_ROOT / cfg["paths"]["processed_data_dir"] / f"{cfg['main_dataset']}_dataset.npz")
    with open(PROJECT_ROOT / cfg["paths"]["processed_data_dir"] / f"{cfg['main_dataset']}_blocks.json") as f:
        test_blocks = [b["id"] for b in json.load(f) if b["split"] == "test"]
    rng = np.random.default_rng(args.seed)
    idx = np.sort(rng.choice(len(d["test_db_X"]), args.n, replace=False))
    X = d["test_db_X"][idx]
    device = get_device()
    model, ck = load_checkpoint(runs_dir() / args.run / "model.pt", device)
    Z = embed(model, X, ck["config"]["features"], device).cpu().numpy()
    xy = umap.UMAP(n_neighbors=30, min_dist=0.12, metric="cosine", random_state=args.seed).fit_transform(Z)
    xy = (xy - xy.mean(0)) / xy.std(0)
    rough = detrended_std(X)
    pts = [{
        "x": round(float(xy[i, 0]), 4), "y": round(float(xy[i, 1]), 4),
        "block": test_blocks[int(d["test_db_block"][j])], "heading": int(d["test_db_head"][j]),
        "roughness": round(float(rough[i]), 2), "elev": round(float(X[i].mean()), 1),
        "profile": [round(float(v)) for v in X[i, ::2]],
    } for i, j in enumerate(idx)]
    out = PROJECT_ROOT / "results" / "embedding_projection.json"
    out.write_text(json.dumps({"run": args.run, "method": "umap-cosine", "n": len(pts), "points": pts}))
    print(f"wrote {out} ({len(pts)} points)")


if __name__ == "__main__":
    main()
