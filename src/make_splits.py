"""Partition the sea-masked DEM into spatially separated blocks using Candidate D joint terrain balance."""

import itertools
import json
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import rasterio
from matplotlib.patches import Rectangle

try:
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config


def _split_summary(idxs: tuple[int, ...], block_stats: list[dict], stride_px: int) -> tuple:
    rm = float(np.mean([block_stats[i]["roughness"] for i in idxs]))
    rs = float(np.std([block_stats[i]["roughness"] for i in idxs]))
    rmed = float(np.median([block_stats[i]["roughness"] for i in idxs]))
    em = float(np.mean([block_stats[i]["elev_mean"] for i in idxs]))
    em2 = float(np.mean([block_stats[i]["elev_std"] ** 2 + block_stats[i]["elev_mean"] ** 2 for i in idxs]))
    es = float(np.sqrt(max(0.0, em2 - em ** 2)))
    emed = float(np.median([block_stats[i]["elev_mean"] for i in idxs]))
    cols = [block_stats[i]["col"] // stride_px for i in idxs]
    adj = sum(
        1
        for a, b in itertools.combinations(idxs, 2)
        if abs(block_stats[a]["row"] // stride_px - block_stats[b]["row"] // stride_px)
        + abs(block_stats[a]["col"] // stride_px - block_stats[b]["col"] // stride_px)
        == 1
    )
    return rm, rs, rmed, em, es, emed, cols, adj


def assign_joint_terrain_splits(blocks: list[dict], block_arrays: list[np.ndarray], stride_px: int) -> None:
    """Assign 6/3/3 train/val/test splits minimizing joint roughness + elevation imbalance (Candidate D)."""
    if len(blocks) != 12:
        rng = np.random.default_rng(42)
        for g in np.array_split(np.arange(len(blocks)), 3):
            perm = rng.permutation(g)
            blocks[perm[0]]["split"] = "test"
            blocks[perm[1]]["split"] = "val"
            for i in perm[2:]:
                blocks[i]["split"] = "train"
        return

    block_stats = []
    all_valid = []
    for b, arr in zip(blocks, block_arrays):
        valid_vals = arr[~np.isnan(arr)]
        all_valid.append(valid_vals)
        block_stats.append(
            {
                "row": b["row"],
                "col": b["col"],
                "roughness": b["roughness"],
                "elev_mean": float(valid_vals.mean()),
                "elev_std": float(valid_vals.std()),
            }
        )

    all_e = np.concatenate(all_valid)
    g_em, g_es = float(all_e.mean()), float(all_e.std())
    all_r = np.array([b["roughness"] for b in blocks])
    g_rm, g_rs, g_rmed = float(all_r.mean()), float(all_r.std()), float(np.median(all_r))

    best_key = None
    best_alloc = None
    all_idx = set(range(12))
    for train_idx in itertools.combinations(range(12), 6):
        rem = sorted(all_idx - set(train_idx))
        for val_idx in itertools.combinations(rem, 3):
            test_idx = tuple(sorted(set(rem) - set(val_idx)))
            tr = _split_summary(train_idx, block_stats, stride_px)
            va = _split_summary(val_idx, block_stats, stride_px)
            te = _split_summary(test_idx, block_stats, stride_px)

            r_err = sum(
                abs(x[0] - g_rm) / g_rm + 0.5 * abs(x[1] - g_rs) / g_rs + 0.5 * abs(x[2] - g_rmed) / g_rm
                for x in (tr, va, te)
            ) / 3.0
            e_err = sum(
                abs(x[3] - g_em) / g_em + 0.5 * abs(x[4] - g_es) / g_es + 0.5 * abs(x[5] - g_em) / g_em
                for x in (tr, va, te)
            ) / 3.0

            # Deterministic tie-break: prefer zero same-split adjacency in val, then index order
            key = (round(r_err + e_err, 12), va[7], val_idx, test_idx)
            if best_key is None or key < best_key:
                best_key = key
                best_alloc = (train_idx, val_idx, test_idx)

    assert best_alloc is not None
    for i in best_alloc[0]:
        blocks[i]["split"] = "train"
    for i in best_alloc[1]:
        blocks[i]["split"] = "val"
    for i in best_alloc[2]:
        blocks[i]["split"] = "test"


def main() -> None:
    cfg = load_project_config()
    name = cfg["main_dataset"]
    splits_cfg = cfg.get("splits", {})
    block_size = int(splits_cfg.get("block_size_px", 700))
    gap = int(splits_cfg.get("gap_px", 128))
    min_valid = float(splits_cfg.get("min_valid_fraction", 0.95))
    split_version = splits_cfg.get("split_version", "candidate_d_v1")

    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    results_dir = PROJECT_ROOT / cfg["paths"]["results_dir"]
    masked_path = proc_dir / f"{name}_masked.tif"
    if not masked_path.is_file():
        raise FileNotFoundError(f"Sea-masked DEM not found: {masked_path}")

    with rasterio.open(masked_path) as ds:
        dem = ds.read(1).astype("float32")
        if ds.nodata is not None:
            dem[dem == ds.nodata] = np.nan
    h, w = dem.shape

    # Cut into blocks with spatial gaps between them
    blocks = []
    r = 0
    while r + block_size <= h:
        c = 0
        while c + block_size <= w:
            blk = dem[r : r + block_size, c : c + block_size]
            valid = float((~np.isnan(blk)).mean())
            if valid >= min_valid:
                gy, gx = np.gradient(blk)
                slope = float(np.nanmean(np.hypot(gx, gy)))  # metres per pixel
                blocks.append({"row": r, "col": c, "valid": valid, "roughness": slope})
            c += block_size + gap
        r += block_size + gap

    print("Usable blocks:", len(blocks))
    blocks.sort(key=lambda b: b["roughness"])
    block_arrays = [dem[b["row"] : b["row"] + block_size, b["col"] : b["col"] + block_size] for b in blocks]

    assign_joint_terrain_splits(blocks, block_arrays, stride_px=block_size + gap)

    # Remove prior block .npy files for this region so stale split files never remain
    for old_npy in Path(proc_dir).glob(f"{name}_b*_*.npy"):
        old_npy.unlink()

    for i, (b, arr) in enumerate(zip(blocks, block_arrays)):
        b["id"] = f"{name}_b{i:02d}"
        b["split_version"] = split_version
        np.save(proc_dir / f"{b['id']}_{b['split']}.npy", arr)

    blocks_json = proc_dir / f"{name}_blocks.json"
    with blocks_json.open("w", encoding="utf-8") as f:
        json.dump(blocks, f, indent=2)

    for s in ["train", "val", "test"]:
        rs = [b["roughness"] for b in blocks if b["split"] == s]
        ids = [b["id"] for b in blocks if b["split"] == s]
        print(
            f"{s}: {len(rs)} blocks {ids}, roughness min/mean/max = "
            f"{min(rs):.2f} / {np.mean(rs):.2f} / {max(rs):.2f}"
        )

    results_dir.mkdir(parents=True, exist_ok=True)
    colors = {"train": "tab:blue", "val": "tab:orange", "test": "tab:red"}
    fig, ax = plt.subplots(figsize=(8, 7))
    ax.imshow(dem, cmap="terrain", alpha=0.6)
    for b in blocks:
        ax.add_patch(
            Rectangle((b["col"], b["row"]), block_size, block_size, fill=False, edgecolor=colors[b["split"]], linewidth=3)
        )
        ax.text(b["col"] + 20, b["row"] + 60, f"{b['id'][-3:]} ({b['split']})", color=colors[b["split"]], fontsize=9)
    plt.title(f"{name} block split ({split_version})")
    plt.savefig(results_dir / f"{name}_splits.png", dpi=120)
    plt.close(fig)


if __name__ == "__main__":
    main()
