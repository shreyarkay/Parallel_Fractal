"""Reproject raw geographic DEMs to auto-selected UTM coordinates at configured resolution."""

import matplotlib.pyplot as plt
import numpy as np
import rasterio

try:
    from dem_utils import PROJECT_ROOT, load_project_config, reproject_dem, utm_epsg
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config, reproject_dem, utm_epsg


def main() -> None:
    cfg = load_project_config()
    regions = [cfg["secondary_dataset"], cfg["main_dataset"]]
    res = float(cfg["dem"]["resolution_m"])
    nodata = float(cfg["dem"].get("nodata_value", -9999.0))
    raw_dir = PROJECT_ROOT / cfg["paths"]["raw_data_dir"]
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    results_dir = PROJECT_ROOT / cfg["paths"]["results_dir"]
    results_dir.mkdir(parents=True, exist_ok=True)

    for name in regions:
        raw_path = raw_dir / f"{name}.tif"
        out_path = proc_dir / f"{name}_utm.tif"
        if not raw_path.is_file():
            raise FileNotFoundError(f"Raw DEM not found: {raw_path}")

        with rasterio.open(raw_path) as src:
            lon = (src.bounds.left + src.bounds.right) / 2.0
            lat = (src.bounds.bottom + src.bounds.top) / 2.0
            dst_crs = utm_epsg(lon, lat)

        crs = reproject_dem(raw_path, out_path, dst_crs=dst_crs, res=res, nodata=nodata)

        with rasterio.open(out_path) as ds:
            dem = ds.read(1).astype("float32")
            if ds.nodata is not None:
                dem[dem == ds.nodata] = np.nan

        print(f"--- {name} ---")
        print("CRS:", crs)
        print("Shape (rows, cols):", dem.shape)
        print("Extent (km):", round(dem.shape[1] * res / 1000, 1), "x", round(dem.shape[0] * res / 1000, 1))
        print("NaN pixels:", int(np.isnan(dem).sum()), f"({100*np.isnan(dem).mean():.1f}%)")
        print("Elevation min/max/mean:", np.nanmin(dem), np.nanmax(dem), round(float(np.nanmean(dem)), 1))
        print("Pixels at exactly 0 m (possible sea):", int((dem == 0).sum()))

        plt.figure()
        plt.imshow(dem, cmap="terrain")
        plt.colorbar(label="Elevation (m)")
        plt.title(name)
        plt.savefig(results_dir / f"{name}_dem.png", dpi=150)
        plt.close()


if __name__ == "__main__":
    main()
