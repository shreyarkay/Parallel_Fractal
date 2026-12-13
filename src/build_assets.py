"""Render static terrain assets for the TerrainMatch web application.

    python src/build_assets.py

Writes to web/public/data/:
  meta.json                 raster geometry, geographic bounds, block layout, elevation stats
  terrain.png               hypsometric + multi-directional hillshade rendering of region2 (1/3 res)
  terrain_height.bin        uint16 heightmap for the 3D view (1/6 res) + scaling in meta.json
  blocks/<id>.png           full-resolution (30 m) rendering of each 700 x 700 block
"""

from __future__ import annotations

import json

import numpy as np
import rasterio
from PIL import Image
from rasterio.warp import transform as warp_transform

try:
    from dem_utils import PROJECT_ROOT, load_project_config
    from trajectories import MARGIN
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config
    from src.trajectories import MARGIN

OUT = PROJECT_ROOT / "web" / "public" / "data"

# Bright hypsometric ramp on white (elevation m -> colour): pale lime lowlands, warm yellow foothills,
# apricot and coral uplands, plum ridges, pale peaks.
RAMP = [
    (0, (233, 242, 214)), (80, (214, 234, 190)), (250, (238, 232, 170)), (500, (248, 214, 150)),
    (800, (244, 182, 132)), (1100, (232, 146, 122)), (1400, (196, 120, 140)), (1700, (160, 116, 160)),
    (1900, (236, 230, 240)),
]
WATER = (226, 236, 252)


def ramp_colour(z: np.ndarray) -> np.ndarray:
    xs = np.array([r[0] for r in RAMP], dtype=np.float32)
    cols = np.array([r[1] for r in RAMP], dtype=np.float32)
    zc = np.clip(np.nan_to_num(z, nan=0.0), xs[0], xs[-1])
    return np.stack([np.interp(zc, xs, cols[:, k]) for k in range(3)], axis=-1)


def hillshade(z: np.ndarray, cell: float, z_factor: float = 1.6) -> np.ndarray:
    """Multi-directional hillshade (weighted 225/270/315/360 deg azimuths, 45 deg altitude)."""
    zf = np.where(np.isnan(z), np.nanmin(z), z) * z_factor
    gy, gx = np.gradient(zf, cell)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    alt = np.radians(45.0)
    out = np.zeros_like(zf)
    for az, w in ((225, 0.15), (270, 0.25), (315, 0.45), (360, 0.15)):
        a = np.radians(360.0 - az + 90.0)
        out += w * (np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(a - aspect))
    return np.clip(out, 0, 1)


def render(z: np.ndarray, cell: float) -> np.ndarray:
    col = ramp_colour(z)
    sh = hillshade(z, cell)
    lit = col * (0.50 + 0.62 * sh[..., None])          # soft multiply hillshade
    lit = np.clip(lit, 0, 255)
    water = np.isnan(z)
    lit[water] = WATER
    return lit.astype(np.uint8)


def block_mean(z: np.ndarray, f: int) -> np.ndarray:
    h, w = (z.shape[0] // f) * f, (z.shape[1] // f) * f
    zz = z[:h, :w].reshape(h // f, f, w // f, f)
    with np.errstate(invalid="ignore"):
        return np.nanmean(zz, axis=(1, 3))


def main() -> None:
    cfg = load_project_config()
    proc = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    name = cfg["main_dataset"]
    px = float(cfg["dem"]["resolution_m"])
    (OUT / "blocks").mkdir(parents=True, exist_ok=True)

    with rasterio.open(proc / f"{name}_masked.tif") as ds:
        z = ds.read(1).astype(np.float32)
        nod = ds.nodata
        tf = ds.transform
        crs = ds.crs
        H, W = ds.height, ds.width
    z[z == nod] = np.nan

    # Overview texture at 1/3 resolution (90 m)
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        z3 = block_mean(z, 3)
        Image.fromarray(render(z3, px * 3)).save(OUT / "terrain.png", optimize=True)
        # 3D heightmap at 1/6 resolution (180 m); sea -> 0 m
        z6 = block_mean(z, 6)
    hmin, hmax = 0.0, float(np.nanmax(z6))
    q = np.round(np.clip(np.nan_to_num(z6, nan=0.0), hmin, hmax) / hmax * 65535).astype("<u2")
    q.tofile(OUT / "terrain_height.bin")

    with open(proc / f"{name}_blocks.json", encoding="utf-8") as f:
        blocks = json.load(f)
    block_meta = []
    for b in blocks:
        arr = np.load(proc / f"{b['id']}_{b['split']}.npy")
        Image.fromarray(render(arr, px)).save(OUT / "blocks" / f"{b['id']}.png", optimize=True)
        block_meta.append({
            "id": b["id"], "split": b["split"], "row": b["row"], "col": b["col"], "size": int(arr.shape[0]),
            "roughness": round(float(b["roughness"]), 3),
            "elev_min": round(float(np.nanmin(arr)), 1), "elev_max": round(float(np.nanmax(arr)), 1),
            "elev_mean": round(float(np.nanmean(arr)), 1),
        })

    # Geographic corners (WGS84) for coordinate labelling
    xs = [tf.c, tf.c + W * tf.a, tf.c, tf.c + W * tf.a]
    ys = [tf.f, tf.f, tf.f + H * tf.e, tf.f + H * tf.e]
    lon, lat = warp_transform(crs, "EPSG:4326", xs, ys)
    meta = {
        "region": "Coastal Karnataka & Western Ghats, India",
        "source": "Copernicus DEM GLO-30",
        "crs": str(crs), "resolution_m": px, "width": W, "height": H,
        "transform": [tf.a, tf.b, tf.c, tf.d, tf.e, tf.f],
        "corners_lonlat": {"nw": [lon[0], lat[0]], "ne": [lon[1], lat[1]], "sw": [lon[2], lat[2]], "se": [lon[3], lat[3]]},
        "elev_min": round(float(np.nanmin(z)), 1), "elev_max": round(float(np.nanmax(z)), 1),
        "elev_mean": round(float(np.nanmean(z)), 1), "land_fraction": round(float(np.isfinite(z).mean()), 4),
        "overview": {"file": "terrain.png", "factor": 3, "width": int(z3.shape[1]), "height": int(z3.shape[0])},
        "heightmap": {"file": "terrain_height.bin", "factor": 6, "width": int(z6.shape[1]), "height": int(z6.shape[0]),
                      "min": hmin, "max": hmax},
        "ramp": [[e, list(c)] for e, c in RAMP], "water": list(WATER),
        "profile": {"samples": int(cfg["profile"]["length_samples"]), "spacing_m": float(cfg["profile"]["sample_spacing_m"]),
                    "headings": int(cfg["profile"]["num_reference_headings"]),
                    "db_stride_m": float(cfg["profile"]["reference_db_stride_m"]), "margin_px": int(MARGIN)},
        "tolerance_m": float(cfg["evaluation"]["localization_tolerance_m"]),
        "blocks": block_meta,
    }
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1))
    print(f"assets written to {OUT}")


if __name__ == "__main__":
    main()
