"""Shared DEM preprocessing and project configuration utilities."""

import json
from pathlib import Path

import rasterio
from rasterio.warp import Resampling, calculate_default_transform, reproject

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = PROJECT_ROOT / "configs" / "project_config.json"


def load_project_config(config_path: Path | None = None) -> dict:
    """Load and validate project_config.json from the repository root."""
    path = Path(config_path) if config_path is not None else DEFAULT_CONFIG_PATH
    if not path.is_file():
        raise FileNotFoundError(f"Project configuration not found: {path}")
    with path.open("r", encoding="utf-8") as f:
        cfg = json.load(f)
    for key in ("main_dataset", "secondary_dataset", "paths", "dem"):
        if key not in cfg:
            raise KeyError(f"Missing required config section '{key}' in {path}")
    return cfg


def utm_epsg(lon: float, lat: float) -> str:
    """Select northern/southern WGS 84 UTM EPSG code for (lon, lat)."""
    zone = int((lon + 180) // 6) + 1
    return f"EPSG:{32600 + zone if lat >= 0 else 32700 + zone}"


def reproject_dem(
    src_path: str | Path,
    dst_path: str | Path,
    dst_crs: str = "EPSG:32643",
    res: float = 30.0,
    nodata: float = -9999.0,
) -> str:
    """Reproject a single-band DEM GeoTIFF to target CRS/resolution using bilinear resampling."""
    src_path = Path(src_path)
    dst_path = Path(dst_path)
    if not src_path.is_file():
        raise FileNotFoundError(f"Source DEM not found: {src_path}")
    if res <= 0:
        raise ValueError(f"Resolution must be positive, got {res}")

    dst_path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(src_path) as src:
        if src.crs is None:
            raise ValueError(f"Source DEM has no CRS defined: {src_path}")
        transform, w, h = calculate_default_transform(
            src.crs, dst_crs, src.width, src.height, *src.bounds, resolution=res
        )
        meta = src.meta.copy()
        meta.update(crs=dst_crs, transform=transform, width=w, height=h, nodata=nodata, dtype="float32")
        with rasterio.open(dst_path, "w", **meta) as dst:
            reproject(
                source=rasterio.band(src, 1),
                destination=rasterio.band(dst, 1),
                src_transform=src.transform,
                src_crs=src.crs,
                dst_transform=transform,
                dst_crs=dst_crs,
                dst_nodata=nodata,
                resampling=Resampling.bilinear,
            )
    return dst_crs


def main() -> None:
    cfg = load_project_config()
    sec = cfg["secondary_dataset"]
    raw_dir = PROJECT_ROOT / cfg["paths"]["raw_data_dir"]
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    dst_crs = cfg["dem"]["processed_crs"]
    res = cfg["dem"]["resolution_m"]
    nodata = cfg["dem"].get("nodata_value", -9999.0)
    reproject_dem(raw_dir / f"{sec}.tif", proc_dir / f"{sec}_utm.tif", dst_crs=dst_crs, res=res, nodata=nodata)


if __name__ == "__main__":
    main()
