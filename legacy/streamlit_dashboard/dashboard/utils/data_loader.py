"""Read-only cached data loaders and database preparation for TerrainMatch."""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
import streamlit as st

from src.baselines import prepare_db
from src.dem_utils import PROJECT_ROOT, load_project_config


@st.cache_data(show_spinner=False)
def get_project_config() -> dict:
    return load_project_config()


@st.cache_data(show_spinner=False)
def get_blocks_metadata() -> list[dict]:
    cfg = get_project_config()
    name = cfg["main_dataset"]
    blocks_path = PROJECT_ROOT / cfg["paths"]["processed_data_dir"] / f"{name}_blocks.json"
    if not blocks_path.is_file():
        raise FileNotFoundError(f"Block metadata not found: {blocks_path}")
    with blocks_path.open("r", encoding="utf-8") as f:
        return json.load(f)


@st.cache_data(show_spinner=False)
def get_block_elevation_summary() -> pd.DataFrame:
    """Compute per-block elevation and roughness stats from active .npy files."""
    cfg = get_project_config()
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    blocks = get_blocks_metadata()
    rows = []
    for b in blocks:
        npy_path = proc_dir / f"{b['id']}_{b['split']}.npy"
        if not npy_path.is_file():
            raise FileNotFoundError(f"Block array missing: {npy_path}")
        arr = np.load(npy_path)
        valid = arr[~np.isnan(arr)]
        rows.append(
            {
                "id": b["id"],
                "split": b["split"],
                "row": int(b["row"]),
                "col": int(b["col"]),
                "valid_pct": 100.0 * float(b["valid"]),
                "roughness_m_px": float(b["roughness"]),
                "elev_min_m": float(valid.min()),
                "elev_max_m": float(valid.max()),
                "elev_mean_m": float(valid.mean()),
                "elev_median_m": float(np.median(valid)),
                "elev_std_m": float(valid.std()),
            }
        )
    return pd.DataFrame(rows)


@st.cache_data(show_spinner=False)
def get_dem_overview_and_downsampled(dem_kind: str = "masked", stride: int = 8) -> dict:
    """Load downsampled DEM array + exact raster metadata using windowed/decimated reads."""
    cfg = get_project_config()
    name = cfg["main_dataset"]
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    suffix = "masked" if dem_kind == "masked" else "utm"
    dem_path = proc_dir / f"{name}_{suffix}.tif"
    if not dem_path.is_file():
        raise FileNotFoundError(f"DEM file not found: {dem_path}")

    with rasterio.open(dem_path) as ds:
        w, h = ds.width, ds.height
        crs = str(ds.crs)
        res = ds.res
        bounds = ds.bounds
        nodata = ds.nodata
        tf = ds.transform

        # Exact full-raster stats via block windows (low memory footprint)
        cnt = 0
        total = w * h
        inv = 0
        elev_sum = 0.0
        elev_min = float("inf")
        elev_max = float("-inf")
        for _, win in ds.block_windows(1):
            blk = ds.read(1, window=win).astype(np.float64)
            mask = np.isnan(blk) if nodata is None else (np.isnan(blk) | (blk == nodata))
            inv += int(mask.sum())
            vals = blk[~mask]
            if vals.size:
                cnt += vals.size
                elev_sum += float(vals.sum())
                elev_min = min(elev_min, float(vals.min()))
                elev_max = max(elev_max, float(vals.max()))

        # Decimated grid for fast interactive Plotly heatmap
        out_h = max(1, h // stride)
        out_w = max(1, w // stride)
        small = ds.read(1, out_shape=(out_h, out_w), resampling=rasterio.enums.Resampling.nearest).astype(np.float32)
        if nodata is not None:
            small[small == nodata] = np.nan

    return {
        "path": str(dem_path),
        "width": w,
        "height": h,
        "crs": crs,
        "res": res,
        "bounds": (bounds.left, bounds.bottom, bounds.right, bounds.top),
        "transform_tuple": tuple(tf)[:6],
        "nodata": nodata,
        "valid_pixels": cnt,
        "invalid_pixels": inv,
        "invalid_pct": 100.0 * inv / total,
        "elev_min_m": elev_min,
        "elev_max_m": elev_max,
        "elev_mean_m": elev_sum / cnt if cnt else float("nan"),
        "small": small,
        "stride": stride,
    }


@st.cache_data(show_spinner=False)
def get_dataset_summary() -> dict:
    """Inspect dataset NPZ keys and shapes without duplicating large arrays."""
    cfg = get_project_config()
    name = cfg["main_dataset"]
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    ds_path = proc_dir / f"{name}_dataset.npz"
    cond_path = proc_dir / f"{name}_conditions.npz"
    if not ds_path.is_file():
        raise FileNotFoundError(f"Dataset archive not found: {ds_path}")
    if not cond_path.is_file():
        raise FileNotFoundError(f"Conditions archive not found: {cond_path}")

    with np.load(ds_path, mmap_mode="r") as d:
        shapes = {k: tuple(d[k].shape) for k in d.files}
    with np.load(cond_path, mmap_mode="r") as c:
        cond_keys = list(c.files)

    val_conds = [k[4:] for k in cond_keys if k.startswith("val_")]
    test_conds = [k[5:] for k in cond_keys if k.startswith("test_")]
    return {
        "dataset_path": str(ds_path),
        "conditions_path": str(cond_path),
        "shapes": shapes,
        "val_conditions": val_conds,
        "test_conditions": test_conds,
    }


@st.cache_resource(show_spinner=False)
def get_dataset_npz():
    """Return read-only cached NpzFile handle for region2_dataset.npz."""
    cfg = get_project_config()
    path = PROJECT_ROOT / cfg["paths"]["processed_data_dir"] / f"{cfg['main_dataset']}_dataset.npz"
    if not path.is_file():
        raise FileNotFoundError(f"Dataset archive not found: {path}")
    return np.load(path)


@st.cache_resource(show_spinner=False)
def get_conditions_npz():
    """Return read-only cached NpzFile handle for region2_conditions.npz."""
    cfg = get_project_config()
    path = PROJECT_ROOT / cfg["paths"]["processed_data_dir"] / f"{cfg['main_dataset']}_conditions.npz"
    if not path.is_file():
        raise FileNotFoundError(f"Conditions archive not found: {path}")
    return np.load(path)


@st.cache_resource(show_spinner="Preparing 295,704-profile reference database...")
def get_prepared_database(split: str) -> dict:
    """Precompute and cache baseline DB tensors once per split ('val' or 'test')."""
    if split not in ("val", "test"):
        raise ValueError(f"Split must be 'val' or 'test', got {split}")
    d = get_dataset_npz()
    return prepare_db(d[f"{split}_db_X"])


@st.cache_data(show_spinner=False)
def get_baseline_results(split: str) -> pd.DataFrame:
    """Load Phase 4 baseline CSV results for 'val' or 'test'."""
    if split not in ("val", "test"):
        raise ValueError(f"Split must be 'val' or 'test', got {split}")
    cfg = get_project_config()
    csv_path = PROJECT_ROOT / cfg["paths"]["results_dir"] / f"baseline_{split}.csv"
    if not csv_path.is_file():
        raise FileNotFoundError(f"Baseline results CSV not found: {csv_path}")
    return pd.read_csv(csv_path)


def raster_xy_to_utm(xy: np.ndarray, transform_tuple: tuple) -> tuple[np.ndarray, np.ndarray]:
    """Convert raster-origin metre coordinates (row_m, col_m) to UTM (Easting_m, Northing_m)."""
    cfg = get_project_config()
    px = float(cfg["dem"]["resolution_m"])
    a, b, c, d, e, f = transform_tuple
    arr = np.atleast_2d(xy)
    row_px = arr[:, 0] / px
    col_px = arr[:, 1] / px
    easting = a * col_px + b * row_px + c
    northing = d * col_px + e * row_px + f
    return easting, northing

