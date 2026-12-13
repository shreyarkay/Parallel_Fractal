"""Connected-component sea and estuary masking for the projected primary DEM."""

import matplotlib.pyplot as plt
import numpy as np
import rasterio
from scipy import ndimage

try:
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config

SEA_ELEV_THRESH_M = 1.0
MIN_SEA_COMPONENT_PX = 5000
DILATION_ITERATIONS = 10


def main() -> None:
    cfg = load_project_config()
    name = cfg["main_dataset"]
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    results_dir = PROJECT_ROOT / cfg["paths"]["results_dir"]
    nodata = float(cfg["dem"].get("nodata_value", -9999.0))

    in_path = proc_dir / f"{name}_utm.tif"
    out_path = proc_dir / f"{name}_masked.tif"
    if not in_path.is_file():
        raise FileNotFoundError(f"Projected DEM not found: {in_path}")

    with rasterio.open(in_path) as ds:
        dem = ds.read(1).astype("float32")
        meta = ds.meta.copy()
        if ds.nodata is not None:
            dem[dem == ds.nodata] = np.nan

    # Sea = near-zero elevation, in large connected blobs only
    low = np.nan_to_num(dem, nan=999.0) <= SEA_ELEV_THRESH_M
    labels, n = ndimage.label(low)
    sizes = ndimage.sum(low, labels, range(1, n + 1))
    sea = np.isin(labels, [i + 1 for i, s in enumerate(sizes) if s > MIN_SEA_COMPONENT_PX])

    # Grow the mask a little to remove flat beaches and estuary edges
    sea = ndimage.binary_dilation(sea, iterations=DILATION_ITERATIONS)
    dem[sea] = np.nan

    print("Sea masked: %.1f%%" % (100 * sea.mean()))
    print("Valid land pixels: %.1f%%" % (100 * (~np.isnan(dem)).mean()))
    print("Land elevation min/max/mean:", np.nanmin(dem), np.nanmax(dem), round(float(np.nanmean(dem)), 1))

    out = dem.copy()
    out[np.isnan(out)] = nodata
    meta.update(nodata=nodata, dtype="float32")
    with rasterio.open(out_path, "w", **meta) as dst:
        dst.write(out, 1)

    results_dir.mkdir(parents=True, exist_ok=True)
    plt.figure(figsize=(8, 7))
    plt.imshow(dem, cmap="terrain")
    plt.colorbar(label="Elevation (m)")
    plt.title(f"{name} after sea mask")
    plt.savefig(results_dir / f"{name}_masked.png", dpi=120)
    plt.close()


if __name__ == "__main__":
    main()
