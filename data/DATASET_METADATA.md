# Dataset Metadata and Inventory

## A. Dataset Overview

- **Project Purpose:** Deep-learning based terrain profile matching for GPS-denied navigation, comparing conventional DEM correlation baselines against standalone and contrastive 1D CNN models.
- **DEM Source:** Copernicus DEM GLO-30 (Global 30 m Digital Surface Model).
- **Geographic Coverage & Coordinates:**
  - **`region2` (Primary Dataset):** Covers approximately 97.6 km × 99.6 km across coastal Karnataka and the Western Ghats, India (`74.60°–75.50° E`, `13.00°–13.90° N` in `EPSG:4326`; reprojected to `EPSG:32643` / WGS 84 UTM Zone 43N).
  - **`region1` (Secondary / Debugging Dataset):** Covers approximately 12.4 km × 8.8 km inland (`75.76°–75.87° E`, `13.67°–13.75° N` in `EPSG:4326`).
- **Raster Resolution:** 1 arc-second (`0.0002777778°`) in raw `EPSG:4326`; resampled to `30 m × 30 m` in projected `EPSG:32643`.
- **Elevation Characteristics:**
  - `region2` spans from Arabian Sea coastal levels (`-3.11 m` raw / `0.0 m` sea pixels) up to Western Ghats peaks (`1890.69 m` raw; land mean `420.48 m` after sea masking).
  - `region1` spans `638.96 m` to `987.04 m` (mean `698.24 m`), containing no sea pixels.
- **Role Distinction:** `region2` provides sufficient area (~100 km × 100 km) and terrain diversity (flat coastal plains, moderate foothills, and rugged Western Ghats ridges) to partition into spatially separated `21 km × 21 km` train/validation/test blocks. `region1` is too small for multi-block spatial splitting and is retained strictly for quick pipeline debugging.

---

## B. Raw Data Inventory

All metadata below was directly measured via `rasterio` (with windowed/block reads) without modifying the source files.

| Property | `data/raw/region1.tif` | `data/raw/region2.tif` |
|---|---|---|
| File name | `region1.tif` | `region2.tif` |
| File size (bytes) | `454,315` | `39,470,810` |
| Width × Height (pixels) | `413 × 286` | `3240 × 3240` |
| Number of bands | `1` | `1` |
| Coordinate Reference System | `EPSG:4326` | `EPSG:4326` |
| Geographic bounds (W, S, E, N) | `75.7596°, 13.6701°, 75.8743°, 13.7496°` | `74.5999°, 13.0001°, 75.4999°, 13.9001°` |
| Pixel resolution | `(0.00027778°, 0.00027778°)` (~30 m) | `(0.00027778°, 0.00027778°)` (~30 m) |
| Data type | `float32` | `float32` |
| NoData value | `None` | `None` |
| Minimum elevation (m) | `638.9595` | `-3.1076` |
| Maximum elevation (m) | `987.0356` | `1890.6917` |
| Mean elevation (m) | `698.2373` | `370.7102` |
| Invalid / NoData pixels | `0` (`0.0000%`) | `0` (`0.0000%`) |
| Readable via Rasterio | Yes (`window_shape=(64, 64)`) | Yes (`window_shape=(64, 64)`) |

---

## C. Processed Data Inventory

All files below already existed in `data/processed/` prior to Phase 1 completion and were preserved unmodified.

### 1. Projected and Masked DEM GeoTIFFs
- **`data/processed/region1_utm.tif`** (`490,522` bytes): `415 × 295` pixels, `EPSG:32643`, `30 m × 30 m`, `float32`, `nodata=-9999.0`. Valid pixels: `121,130`; NoData pixels: `1,295` (`1.06%`). Elevation min/max/mean: `639.78 / 986.40 / 698.2 m`.
- **`data/processed/region2_utm.tif`** (`43,233,418` bytes): `3254 × 3320` pixels (`97.62 km × 99.60 km`), `EPSG:32643`, `30 m × 30 m`, `float32`, `nodata=-9999.0`. Valid pixels: `10,773,779`; NoData pixels: `29,501` (`0.27%`); pixels at `0.0 m`: `1,149,449`. Elevation min/max/mean: `-1.82 / 1890.40 / 370.63 m`.
- **`data/processed/region2_masked.tif`** (`43,233,418` bytes): `3254 × 3320` pixels, `EPSG:32643`, `30 m × 30 m`, `float32`, `nodata=-9999.0`. Sea mask applied (`elevation <= 1.0 m`, connected components `> 5,000` pixels, `10`-iteration binary dilation). Valid land pixels: `9,494,691` (`87.89%`); NoData pixels: `1,308,589` (`12.11%`); `0` pixels at `0.0 m`. Land elevation min/max/mean: `-1.10 / 1890.40 / 420.48 m`.

### 2. Spatial Block Metadata and Block Arrays
- **`data/processed/region2_blocks.json`**: Records `12` non-overlapping `700 × 700` pixel blocks (`21 km × 21 km`), separated by `128`-pixel (`3,840 m`) gaps, each with `valid >= 0.95` and `split_version = "candidate_d_v1"` (Joint Terrain-Balanced split):
  - **Train (`6` blocks):** `region2_b00` (`roughness=2.96`), `region2_b03` (`4.23`), `region2_b04` (`4.24`), `region2_b07` (`5.88`), `region2_b08` (`6.91`), `region2_b11` (`9.19`) — mean roughness `5.57 m/px`, mean elevation `475.1 m`.
  - **Validation (`3` blocks):** `region2_b01` (`3.30`), `region2_b06` (`4.79`), `region2_b10` (`8.12`) — mean roughness `5.40 m/px`, mean elevation `488.6 m`.
  - **Test (`3` blocks):** `region2_b02` (`4.08`), `region2_b05` (`4.38`), `region2_b09` (`6.92`) — mean roughness `5.13 m/px`, mean elevation `528.1 m`.
- **Active block arrays (`12` files, `1,960,128` bytes each, shape `(700, 700)`, `float32`):**
  `region2_b00_train.npy`, `region2_b01_val.npy`, `region2_b02_test.npy`, `region2_b03_train.npy`, `region2_b04_train.npy`, `region2_b05_test.npy`, `region2_b06_val.npy`, `region2_b07_train.npy`, `region2_b08_train.npy`, `region2_b09_test.npy`, `region2_b10_val.npy`, `region2_b11_train.npy`.
- **Archived/quarantined stale `.npy` artifacts (moved out of `data/processed/` into `backups/quarantine_stale_npy_20261126/`):**
  - Former Candidate A stale duplicates: `region2_b01_val.npy`, `region2_b02_train.npy`, `region2_b07_train.npy`.
  - Legacy `region1` arrays: `region1_train.npy` `(295, 162)`, `region1_val.npy` `(295, 0)`, `region1_test.npy` `(295, 63)`.
- **Downstream Sync Notice:** Phase 3 datasets (`region2_dataset.npz`, `region2_conditions.npz`) have been regenerated for `candidate_d_v1`. Phase 4 `results/baseline_test.csv` still reflects the pre-Phase-3 Candidate A run and awaits regeneration in Phase 4.

### 3. Generated Profile Dataset (`data/processed/region2_dataset.npz`, `195,279,294` bytes)
Contains `20` arrays generated from `candidate_d_v1` using symmetric `[MARGIN, size - MARGIN)` (`[128, 572)`) start-coordinate sampling (`64` samples per profile at `60 m` spacing = `3,780 m` profile length; `8` discrete headings in `45°` increments; `4`-pixel / `120 m` database stride):
- `train_X` `(100000, 64)` `float32`, `train_xy` `(100000, 2)` `float32`, `train_head` `(100000,)` `int64`, `train_block` `(100000,)` `int64`
- `val_q_X` `(3000, 64)` `float32`, `val_q_xy` `(3000, 2)` `float32`, `val_q_head` `(3000,)` `int64`, `val_q_block` `(3000,)` `int64`
- `val_db_X` `(295704, 64)` `float32`, `val_db_xy` `(295704, 2)` `float32`, `val_db_head` `(295704,)` `int64`, `val_db_block` `(295704,)` `int64` (`36,963` profiles per heading = exact `12.50%` uniform)
- `test_q_X` `(3000, 64)` `float32`, `test_q_xy` `(3000, 2)` `float32`, `test_q_head` `(3000,)` `int64`, `test_q_block` `(3000,)` `int64`
- `test_db_X` `(295704, 64)` `float32`, `test_db_xy` `(295704, 2)` `float32`, `test_db_head` `(295704,)` `int64`, `test_db_block` `(295704,)` `int64` (`36,963` profiles per heading = exact `12.50%` uniform)

### 4. Noise-Condition Dataset (`data/processed/region2_conditions.npz`, `27,657,142` bytes)
Contains `36` `float32` arrays of shape `(3000, 64)` (`18` `val_*` and `18` `test_*`) generated with independent split RNG offsets (`val` offset `0`, `test` offset `1000`) and base seeds (`sigma=100`, `keep=200`, `bias=310`, `drift=400`, `combined=500`):
- `clean`
- Gaussian noise: `sigma0`, `sigma1`, `sigma2`, `sigma5`, `sigma10`, `sigma20`
- Sparsification (linearly interpolated): `keep100`, `keep75`, `keep50`, `keep25`
- Constant bias (with `sigma=2.0 m` Gaussian noise): `bias0`, `bias5`, `bias20`
- Linear drift (with `sigma=2.0 m` Gaussian noise): `drift0`, `drift5`, `drift20`
- Combined degradation (`sigma=5`, `bias=5`, `drift=5`, `keep=0.5`): `combined`

---

## D. Data Lineage

```text
data/raw/region{1,2}.tif (EPSG:4326, ~30 m)
  |
  |  [src/process_regions.py] Auto-UTM zone selection (EPSG:32643), 30 m bilinear resampling
  v
data/processed/region{1,2}_utm.tif (EPSG:32643, 30 m, nodata=-9999)
  |
  |  [src/mask_sea.py] Elevation <= 1.0 m, connected components > 5000 px, 10x dilation -> NaN/-9999
  v
data/processed/region2_masked.tif
  |
  |  [src/make_splits.py] 700x700 px blocks, 128 px gaps, >=95% valid, Candidate D joint terrain 6/3/3 split
  v
data/processed/region2_blocks.json + region2_b{00..11}_{train,val,test}.npy
  |
  |  [src/trajectories.py] 64 samples @ 60 m, 8 headings, 120 m DB stride, bilinear interpolation
  v
data/processed/region2_dataset.npz
  |
  |  [src/noise.py] Deterministic Gaussian noise, bias, drift, sparsification, and combined conditions
  v
data/processed/region2_conditions.npz
```

---

## E. Data Attribution

Copernicus DEM GLO-30 (c) DLR e.V.

