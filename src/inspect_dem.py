"""Quick read-only inspection and visualization of the debugging DEM."""

import matplotlib.pyplot as plt
import numpy as np
import rasterio

try:
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config


def main() -> None:
    cfg = load_project_config()
    name = cfg["secondary_dataset"]
    raw_path = PROJECT_ROOT / cfg["paths"]["raw_data_dir"] / f"{name}.tif"
    results_dir = PROJECT_ROOT / cfg["paths"]["results_dir"]
    if not raw_path.is_file():
        raise FileNotFoundError(f"Raw DEM not found: {raw_path}")

    with rasterio.open(raw_path) as ds:
        print("CRS:", ds.crs)
        print("Size (w x h):", ds.width, ds.height)
        print("Pixel size:", ds.res)
        print("Bounds:", ds.bounds)
        print("Nodata:", ds.nodata)
        dem = ds.read(1).astype("float32")

    valid = dem if ds.nodata is None else dem[dem != ds.nodata]
    print("Elev min/max/mean:", valid.min(), valid.max(), valid.mean())

    results_dir.mkdir(parents=True, exist_ok=True)
    plt.figure()
    plt.imshow(np.ma.masked_equal(dem, ds.nodata) if ds.nodata is not None else dem, cmap="terrain")
    plt.colorbar(label="Elevation (m)")
    plt.savefig(results_dir / f"{name}_dem.png", dpi=150)
    plt.close()


if __name__ == "__main__":
    main()
