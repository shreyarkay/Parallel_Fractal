"""Generate terrain elevation profiles and reference databases using symmetric [MARGIN, size - MARGIN) sampling."""

import json
import numpy as np
from scipy.ndimage import map_coordinates

try:
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config

_CFG = load_project_config()
_PROF = _CFG.get("profile", {})

NAME = _CFG["main_dataset"]
PROC_DIR = PROJECT_ROOT / _CFG["paths"]["processed_data_dir"]
PX = float(_CFG["dem"]["resolution_m"])                                # pixel size in metres
N_SAMPLES = int(_PROF.get("length_samples", 64))                       # samples per profile
SPACING_M = float(_PROF.get("sample_spacing_m", 60.0))                 # distance between samples (m)
SP = SPACING_M / PX                                                    # spacing in pixels
N_HEAD = int(_PROF.get("num_reference_headings", 8))                   # database headings (45 deg steps)
HEADINGS = np.arange(N_HEAD) * 2 * np.pi / N_HEAD
STRIDE = int(_PROF.get("reference_db_stride_px", 4))                   # database grid step in pixels (120 m)
MARGIN = int(np.ceil((N_SAMPLES - 1) * SP)) + 2                        # symmetric border margin (>= 128 px)


def load_blocks(split: str) -> list[dict]:
    """Load block metadata and arrays for the given split from region2_blocks.json."""
    blocks_path = PROC_DIR / f"{NAME}_blocks.json"
    if not blocks_path.is_file():
        raise FileNotFoundError(f"Block metadata not found: {blocks_path}")
    with blocks_path.open("r", encoding="utf-8") as f:
        meta = json.load(f)
    out = []
    for b in meta:
        if b["split"] == split:
            npy_path = PROC_DIR / f"{b['id']}_{split}.npy"
            if not npy_path.is_file():
                raise FileNotFoundError(f"Block array not found: {npy_path}")
            b["arr"] = np.load(npy_path)
            out.append(b)
    if not out:
        raise ValueError(f"No blocks found for split '{split}' in {blocks_path}")
    return out


def sample_profiles(arr: np.ndarray, rs: np.ndarray, cs: np.ndarray, th: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Bilinear elevation along straight lines. rs, cs = start (pixels), th = heading (rad)."""
    i = np.arange(N_SAMPLES) * SP
    # Snap tiny IEEE-754 residuals (e.g. cos(3*pi/2) = -1.84e-16) to exact 0.0 on cardinal headings
    sin_th = np.where(np.abs(np.sin(th)) < 1e-12, 0.0, np.sin(th))
    cos_th = np.where(np.abs(np.cos(th)) < 1e-12, 0.0, np.cos(th))
    rr = rs[:, None] + i[None, :] * sin_th[:, None]
    cc = cs[:, None] + i[None, :] * cos_th[:, None]
    # order=1 keeps NaN local; order>1 would spread NaN across the whole output
    prof = map_coordinates(arr, np.stack([rr, cc]), order=1, mode="constant", cval=np.nan)
    ok = ~np.isnan(prof).any(axis=1)
    return prof.astype("float32"), ok


def random_samples(blocks: list[dict], n: int, rng: np.random.Generator, discrete_heading: bool = True):
    """n random profiles with symmetric [MARGIN, size - MARGIN) start bounds and uniform headings."""
    X, XY, H, BID = [], [], [], []
    per = int(np.ceil(n * 1.3 / len(blocks)))  # oversample, then drop any NaN-touching profiles
    for bi, b in enumerate(blocks):
        size = b["arr"].shape[0]
        if size <= 2 * MARGIN:
            raise ValueError(f"Block {b['id']} size {size} too small for symmetric margin {MARGIN}")
        rs = rng.uniform(MARGIN, size - MARGIN, per)
        cs = rng.uniform(MARGIN, size - MARGIN, per)
        if discrete_heading:
            hi = rng.integers(0, N_HEAD, per)
            th = HEADINGS[hi]
        else:
            th = rng.uniform(0, 2 * np.pi, per)
            hi = np.full(per, -1)
        prof, ok = sample_profiles(b["arr"], rs, cs, th)
        X.append(prof[ok])
        XY.append(np.stack([(b["row"] + rs[ok]) * PX, (b["col"] + cs[ok]) * PX], 1))
        H.append(hi[ok])
        BID.append(np.full(ok.sum(), bi))
    X, XY, H, BID = map(np.concatenate, (X, XY, H, BID))
    if len(X) < n:
        raise RuntimeError(f"Insufficient valid profiles ({len(X)} < {n})")
    idx = rng.permutation(len(X))[:n]
    return X[idx], XY[idx].astype("float32"), H[idx], BID[idx]


def build_database(blocks: list[dict]):
    """Build reference database on symmetric [MARGIN, size - MARGIN) grid across all 8 headings."""
    X, XY, H, BID = [], [], [], []
    for bi, b in enumerate(blocks):
        size = b["arr"].shape[0]
        if size <= 2 * MARGIN:
            raise ValueError(f"Block {b['id']} size {size} too small for symmetric margin {MARGIN}")
        g = np.arange(MARGIN, size - MARGIN, STRIDE, dtype=float)
        R, C = np.meshgrid(g, g, indexing="ij")
        rs, cs = R.ravel(), C.ravel()
        for hi, th in enumerate(HEADINGS):
            prof, ok = sample_profiles(b["arr"], rs, cs, np.full(len(rs), th))
            X.append(prof[ok])
            XY.append(np.stack([(b["row"] + rs[ok]) * PX, (b["col"] + cs[ok]) * PX], 1))
            H.append(np.full(ok.sum(), hi))
            BID.append(np.full(ok.sum(), bi))
    return (
        np.concatenate(X),
        np.concatenate(XY).astype("float32"),
        np.concatenate(H),
        np.concatenate(BID),
    )


def main() -> None:
    cfg = load_project_config()
    prof_cfg = cfg.get("profile", {})
    n_train = int(prof_cfg.get("n_train_profiles", 100_000))
    n_query = int(prof_cfg.get("n_eval_queries", 3000))
    seeds = prof_cfg.get("trajectory_seeds", {"train": 1, "val": 2, "test": 3})

    out = {}
    train_blocks = load_blocks("train")
    X, XY, H, B = random_samples(train_blocks, n_train, np.random.default_rng(int(seeds["train"])))
    out.update(train_X=X, train_xy=XY, train_head=H, train_block=B)

    for split in ("val", "test"):
        blocks = load_blocks(split)
        X, XY, H, B = random_samples(blocks, n_query, np.random.default_rng(int(seeds[split])))
        out.update({f"{split}_q_X": X, f"{split}_q_xy": XY, f"{split}_q_head": H, f"{split}_q_block": B})
        X, XY, H, B = build_database(blocks)
        out.update({f"{split}_db_X": X, f"{split}_db_xy": XY, f"{split}_db_head": H, f"{split}_db_block": B})

    out_path = PROC_DIR / f"{NAME}_dataset.npz"
    np.savez(out_path, **out)
    print(f"Saved {out_path}")

    for k, v in out.items():
        if k.endswith("_X"):
            print(
                f"{k:12s} shape={v.shape}  profile std (roughness) "
                f"p10/p50/p90 = {np.percentile(v.std(1), [10, 50, 90]).round(1)}"
            )


if __name__ == "__main__":
    main()
