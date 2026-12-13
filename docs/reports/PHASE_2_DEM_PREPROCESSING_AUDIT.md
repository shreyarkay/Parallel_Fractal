# PHASE 2 — DEM PREPROCESSING AND GEOGRAPHIC SPLITTING: READ-ONLY TECHNICAL AUDIT

**Project:** Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation  
**Audit Scope:** Phase 2 (DEM Reprojection, Sea Masking, Geographic Block Splitting, Roughness Stratification, Artifact & Code Integrity)  
**Audit Mode:** Strictly read-only (no scripts modified; no DEMs, masks, blocks, or results regenerated; no files deleted or renamed).

---

## A. Executive Summary

Phase 2's core algorithmic pipeline (`src/process_regions`, `src/mask_sea.py`, `src/make_splits.py`) has been implemented and executed on `region2.tif`, producing mathematically reproducible and spatially non-overlapping outputs (`region2_utm.tif`, `region2_masked.tif`, `region2_blocks.json`, and 12 active `region2_b00`–`region2_b11` `.npy` arrays). Independent in-memory verification confirms **exact pixel-for-pixel agreement** between `mask_sea.py` and `region2_masked.tif`, **exact record-for-record agreement** between `make_splits.py` and `region2_blocks.json`, **zero block overlaps**, and a **minimum cross-split spatial gap of 128 pixels (3,840 m)**—exceeding the 3,780 m profile length.

However, Phase 2 is **PARTIALLY COMPLETED / NEEDS CORRECTION** prior to finalizing downstream datasets and model training due to:
1. **Stale duplicate block files in `data/processed/`** (`region2_b01_val.npy`, `region2_b02_train.npy`, `region2_b07_train.npy`) left behind by an earlier `make_splits.py` run that pose a latent cross-split data leakage risk if any future script globs `*.npy`.
2. **Terrain & elevation distribution imbalance across splits**, where the `train` split is smoother on average (`4.99 m/px` vs `6.02 m/px` val and `5.67 m/px` test) and contains coastal-plain blocks (`b00`, `b01`, `b05`, mean elevations `49–88 m`) absent from `val` and `test`.
3. **Code quality and packaging issues**, including extensionless `src/process_regions`, import-time execution in `src/dem_utils.py`, hardcoded relative paths disconnected from `configs/project_config.json`, missing `__main__` guards, and uncleaned legacy `region1_*.npy` artifacts.

---

## B. Files and Components Inspected

| Component | Path | Role in Phase 2 |
|---|---|---|
| Reprojection script | `src/process_regions` | Reprojects `region1.tif` and `region2.tif` to auto-detected UTM (`30 m`, bilinear) + summary stats/plots |
| Legacy reprojection helper | `src/dem_utils.py` | Early `region1.tif` reprojection helper (hardcoded `EPSG:32643`, runs at import time) |
| Legacy inspection helper | `src/inspect_dem.py` | Early `region1.tif` inspection & plot script |
| Sea masking script | `src/mask_sea.py` | Connected-component sea identification and 10-pixel mask dilation on `region2_utm.tif` |
| Block splitting script | `src/make_splits.py` | `700 × 700` block grid with `128 px` gaps, roughness computation, and stratified `6/3/3` split |
| Project config | `configs/project_config.json` | Phase 1 reference config (`EPSG:32643`, `30 m`, `region2` / `region1`) |
| Raw DEMs | `data/raw/region1.tif`, `data/raw/region2.tif` | Original Copernicus DEM GLO-30 inputs (`EPSG:4326`) |
| Projected DEMs | `data/processed/region1_utm.tif`, `data/processed/region2_utm.tif` | Bilinearly reprojected `30 m` UTM Zone 43N rasters |
| Sea-masked DEM | `data/processed/region2_masked.tif` | Sea-masked UTM DEM (`nodata = -9999.0`) |
| Split metadata & arrays | `data/processed/region2_blocks.json`, `data/processed/*.npy` | `12` active `region2` blocks, `3` stale `region2` blocks, `3` legacy `region1` arrays |
| Downstream scripts (glob check) | `src/trajectories.py`, `src/noise.py`, `src/baselines.py` | Inspected to verify how `data/processed/` files are consumed |

---

## C. DEM Reprojection Verification

Independent inspection with `rasterio` and `rasterio.warp.calculate_default_transform(..., resolution=30)` verified both `region1` and `region2` reprojections against `src/process_regions` and `configs/project_config.json`:

| Metric | `region1` Raw -> UTM | `region2` Raw -> UTM | Config / Expected |
|---|---|---|---|
| **Input CRS** | `EPSG:4326` | `EPSG:4326` | `EPSG:4326` |
| **Output CRS** | `EPSG:32643` (auto-UTM match) | `EPSG:32643` (auto-UTM match) | `EPSG:32643` |
| **Output Resolution** | `(30.0, 30.0)` m | `(30.0, 30.0)` m | `30` m |
| **Resampling** | Bilinear (`Resampling.bilinear`) | Bilinear (`Resampling.bilinear`) | Bilinear |
| **Raw Dimensions (W × H)** | `413 × 286` (`0.00027778°`) | `3240 × 3240` (`0.00027778°`) | `3240 × 3240` (`region2`) |
| **UTM Dimensions (W × H)** | `415 × 295` (`tf_match=True`) | `3254 × 3320` (`tf_match=True`) | Matches `calculate_default_transform` |
| **UTM Bounds (E, N in m)** | E `[582118.2, 594568.2]`, N `[1511353.2, 1520203.2]` | E `[456608.1, 554228.1]`, N `[1437138.8, 1536738.8]` | ~97.62 km × 99.60 km (`region2`) |
| **Data Type** | `float32` | `float32` | `float32` |
| **NoData Value** | Raw `None` -> UTM `-9999.0` | Raw `None` -> UTM `-9999.0` | `-9999.0` |
| **Invalid Pixels (`-9999` / `NaN`)** | `1,295` / `122,425` (`1.0578%`) | `29,501` / `10,803,280` (`0.2731%`) | Expected rotation border fill |
| **UTM Elevation Min / Max (m)** | `639.7836` / `986.4031` | `-1.8157` / `1890.3986` | Consistent with raw (`-3.11` / `1890.69`) |
| **UTM Elevation Mean / Std (m)** | `698.1994` / `40.2185` | `370.6264` / `357.6629` | Consistent with raw (`370.71` mean) |

**Assessment:** Reprojection math, automatic UTM Zone 43N selection (`utm_epsg(75.0499, 13.4501) -> EPSG:32643`), `30 m` pixel alignment, affine transform (`tf_match=True`), `float32` dtype, and `-9999.0` border NoData handling are **verified and correct**.

---

## D. Sea Masking Verification

Re-running `src/mask_sea.py`'s exact logic in memory against `data/processed/region2_utm.tif` and comparing pixel-by-pixel with `data/processed/region2_masked.tif` yielded:

- **Low-Elevation Identification:** `low = np.nan_to_num(dem, nan=999) <= 1.0`. Setting pre-existing `NaN` (`-9999.0`) pixels to `999` prevents border NoData pixels from merging into the sea mask.
- **Connected Component Analysis:** `scipy.ndimage.label(low)` (default 4-connectivity) identified **`576`** connected components.
- **Component Size Threshold (`> 5000` pixels):** Exactly **1** component (`id = 1`, **`1,176,014` pixels = `10.8857%`** of raster) exceeded `5,000` pixels (the Arabian Sea and connected coastal estuaries).
- **Mask Dilation (`iterations=10`):** `scipy.ndimage.binary_dilation(sea, iterations=10)` (4-connected cross structuring element, equivalent to a 10-pixel / `300 m` L1 radius) expanded the sea mask from `1,176,014` (`10.8857%`) to **`1,288,250` pixels (`11.9246%`)**.
- **Exact Artifact Match:** `region2_masked.tif` matches the in-memory `mask_sea.py` output **100% identically** (`masked_tif_matches_script_exactly = True`).
- **NoData Preservation & Final Pixel Counts:**
  - Total masked / NoData (`-9999.0`) pixels in `region2_masked.tif`: **`1,308,589` (`12.1129%`)** (combining `1,288,250` dilated sea pixels and `20,339` non-overlapping reprojection border NoData pixels).
  - Remaining valid land pixels: **`9,494,691` (`87.8871%`)**.
  - Remaining land elevation stats: min = **`-1.1004 m`**, max = **`1890.3986 m`**, mean = **`420.4832 m`**, std = **`352.4461 m`**.
- **Land Removal & Coastal Artifacts Check:**
  - Valid land pixels removed strictly by the 10-pixel dilation: **`103,074` pixels** (`min = -0.868 m`, `mean = 6.519 m`, **`max = 96.413 m`**). Because the dilation is purely morphological (not elevation-gated), coastal terrain rising sharply within `300 m` of the shoreline (up to `96.4 m`) is masked out. This does not affect usable splits because the entire western column (`col = 0`) is already excluded (`valid <= 84.75%`).
  - Remaining low-elevation (`<= 1.0 m`) pixels in `region2_masked.tif`: **`2,414` pixels (`0.0223%`)** across **`355`** disconnected small components (maximum component size = `265` pixels; `0` pixels at `0.0 m`; `8` pixels `< 0.0 m`). All `2,414` pixels lie within `row=[141, 3260], col=[71, 781]`, strictly west of `col=828`, so **none fall inside any of the 12 selected blocks** (minimum elevation across all 12 blocks is `1.18 m` in `region2_b05`).

**Assessment:** Sea masking logic and `region2_masked.tif` are **verified and internally consistent**. The `96.4 m` dilation erosion along steep shorelines is a benign side effect outside all split blocks.

---

## E. Geographic Block Splitting Verification

### 1. Spatial Grid Mechanics
`src/make_splits.py` steps across `region2_masked.tif` (`3320 × 3254`) with block size `B = 700` pixels (`21,000 m × 21,000 m`), gap `G = 128` pixels (`3,840 m`), and grid stride `B + G = 828` pixels (`24,840 m`). That forms a `4 × 4` candidate grid (`r, c ∈ {0, 828, 1656, 2484}`):
- **4 Rejected Candidates (`c = 0`, coastal column):**
  - `(r=0, c=0)`: `valid = 84.75%` (`< 95%`)
  - `(r=828, c=0)`: `valid = 51.66%` (`< 95%`)
  - `(r=1656, c=0)`: `valid = 37.30%` (`< 95%`)
  - `(r=2484, c=0)`: `valid = 13.21%` (`< 95%`)
- **12 Accepted Candidates (`c ∈ {828, 1656, 2484}`):** All have `valid >= 99.71%` (`>= 95%`).

In-memory execution of `make_splits.py` reproduced `region2_blocks.json` **exactly** (`exact_match = True`), and every active `.npy` file matched `dem[row:row+700, col:col+700]` **exactly** (`npy_match = True`).

### 2. Per-Block Audit Table

| Block ID | Split | Row Range | Col Range | UTM Easting Bounds (m) | UTM Northing Bounds (m) | Valid % | Elev Mean (m) | Elev Std (m) | Elev Min / Max (m) | Roughness (m/px) |
|---|---|---|---|---|---|---|---|---|---|---|
| `region2_b00` | `train` | `[1656, 2356)` | `[828, 1528)` | `481448.1 – 502448.1` | `1466058.8 – 1487058.8` | 100.00% | 49.23 | 20.04 | 1.50 / 317.53 | 2.9598 |
| `region2_b01` | `train` | `[2484, 3184)` | `[828, 1528)` | `481448.1 – 502448.1` | `1441218.8 – 1462218.8` | 100.00% | 68.44 | 38.44 | 1.99 / 250.62 | 3.3018 |
| `region2_b02` | `val` | `[828, 1528)` | `[1656, 2356)` | `506288.1 – 527288.1` | `1490898.8 – 1511898.8` | 100.00% | 640.71 | 66.98 | 90.53 / 974.53 | 4.0840 |
| `region2_b03` | `test` | `[0, 700)` | `[2484, 3184)` | `531128.1 – 552128.1` | `1515738.8 – 1536738.8` | 99.91% | 688.58 | 70.51 | 585.95 / 1013.04 | 4.2284 |
| `region2_b04` | `train` | `[0, 700)` | `[1656, 2356)` | `506288.1 – 527288.1` | `1515738.8 – 1536738.8` | 99.75% | 656.55 | 53.89 | 556.57 / 969.51 | 4.2421 |
| `region2_b05` | `train` | `[828, 1528)` | `[828, 1528)` | `481448.1 – 502448.1` | `1490898.8 – 1511898.8` | 100.00% | 88.25 | 100.87 | 1.18 / 786.93 | 4.3801 |
| `region2_b06` | `val` | `[828, 1528)` | `[2484, 3184)` | `531128.1 – 552128.1` | `1490898.8 – 1511898.8` | 100.00% | 715.53 | 67.89 | 594.52 / 1105.79 | 4.7925 |
| `region2_b07` | `test` | `[2484, 3184)` | `[1656, 2356)` | `506288.1 – 527288.1` | `1441218.8 – 1462218.8` | 100.00% | 345.59 | 374.32 | 51.42 / 1787.62 | 5.8806 |
| `region2_b08` | `test` | `[0, 700)` | `[828, 1528)` | `481448.1 – 502448.1` | `1515738.8 – 1536738.8` | 99.71% | 434.16 | 249.95 | 21.03 / 1336.49 | 6.9057 |
| `region2_b09` | `train` | `[1656, 2356)` | `[2484, 3184)` | `531128.1 – 552128.1` | `1466058.8 – 1487058.8` | 100.00% | 855.26 | 155.10 | 618.50 / 1653.50 | 6.9190 |
| `region2_b10` | `train` | `[1656, 2356)` | `[1656, 2356)` | `506288.1 – 527288.1` | `1466058.8 – 1487058.8` | 100.00% | 681.69 | 243.94 | 50.29 / 1475.70 | 8.1183 |
| `region2_b11` | `val` | `[2484, 3184)` | `[2484, 3184)` | `531128.1 – 552128.1` | `1441218.8 – 1462218.8` | 100.00% | 676.72 | 385.73 | 91.52 / 1715.06 | 9.1886 |

- **Split Counts:** `train = 6`, `val = 3`, `test = 3` (total `12` unique blocks, `0` missing, `0` duplicate records in JSON).
- **Pairwise Gaps:** `overlaps = 0`; minimum distance between *any* two blocks (and specifically between different splits) is **`128.00` pixels = `3,840.0 m`**.

---

## F. Spatial Leakage Assessment

- **Block Separation vs. Profile Length:** Adjacent blocks are separated by `128 px × 30 m = 3,840 m`. A terrain profile consists of `64` samples spaced at `60 m`, giving a maximum trajectory span of `(64 - 1) × 60 m = 3,780 m` (`126` pixels). Because `3,840 m > 3,780 m`, **no trajectory sampled inside one block can reach or overlap terrain in any other block**.
- **Cross-Split Spatial Leakage:** **None** in the `region2_blocks.json` / active `.npy` split definition (`trajectories.py` samples exclusively inside individual `700 × 700` block arrays).
- **Latent Leakage Vector:** Three stale `.npy` files from an earlier split run exist in `data/processed/` under conflicting split names (see Section H).

---

## G. Roughness Distribution Analysis

Verified roughness statistics (`m/pixel` from `np.hypot(*np.gradient(blk))`, where `1 m/px = 1/30 ≈ 0.0333` dimensionless slope):

| Split | Block Count | Mean (m/px) | Median (m/px) | Std (ddof=0 / ddof=1) | Min (m/px) | Max (m/px) |
|---|---|---|---|---|---|---|
| **Train** | 6 | **4.9868** | 4.3111 | 1.8890 / 2.0693 | 2.9598 | 8.1183 |
| **Validation** | 3 | **6.0217** | 4.7925 | 2.2579 / 2.7654 | 4.0840 | 9.1886 |
| **Test** | 3 | **5.6716** | 5.8806 | 1.1029 / 1.3508 | 4.2284 | 6.9057 |

**Independent Verification:** Matches the earlier audit's values (`4.99`, `6.02`, `5.67 m/px`).

**Terrain-Distribution Imbalance Analysis:**
1. **Smooth-Skewed Training Set:** In the flattest stratum (`b00–b03`, `2.96–4.23 m/px`), random permutation placed the two smoothest blocks (`b00=2.96`, `b01=3.30`) into `train`, leaving `b02=4.08` (`val`) and `b03=4.23` (`test`). Similarly, in the moderate stratum (`b04–b07`), the two smoothest (`4.24, 4.38`) went to `train`. Consequently, `train` mean roughness (`4.99`) is `17.2%` lower than `val` (`6.02`) and `12.1%` lower than `test` (`5.67`).
2. **Elevation-Regime Mismatch:** Three of the six `train` blocks (`b00`, `b01`, `b05`) sit on the low-elevation coastal plain (mean elevations `49.2 m`, `68.4 m`, `88.3 m`). By contrast, `val` has **zero** coastal-plain blocks (lowest block mean elevation `640.7 m`), and `test` has lowest block mean elevation `345.6 m` (`b07`, spanning coastal-to-ridge). Meanwhile, `val` contains the single most rugged block (`b11=9.19`), exceeding `train` (`8.12`) and `test` (`6.91`). While intentional under stratified random sampling (`seed=42`) with `n=12` blocks, this creates a notable domain shift in elevation distribution (relevant to raw-MSE or non-normalized features) and roughness range.

---

## H. Stale and Duplicate File Analysis

SHA-256 hashing and shape inspection of all `.npy` files in `data/processed/` confirmed:

| File | Status | Shape / Dtype | SHA-256 Prefix | Findings |
|---|---|---|---|---|
| `region2_b01_val.npy` | **STALE DUPLICATE** | `(700, 700)` `float32` | `4e7a884d2e0c` | Byte-identical to active `region2_b01_train.npy` (leftover from `00:59:13` run) |
| `region2_b02_train.npy` | **STALE DUPLICATE** | `(700, 700)` `float32` | `624d9395953c` | Byte-identical to active `region2_b02_val.npy` (leftover from `00:59:13` run) |
| `region2_b07_train.npy` | **STALE DUPLICATE** | `(700, 700)` `float32` | `2015ea12e5cc` | Byte-identical to active `region2_b07_test.npy` (leftover from `00:59:13` run) |
| `region1_train.npy` | **OBSOLETE LEGACY** | `(295, 162)` `float32` | `8b59ccb27a08` | Unreferenced early `region1` split artifact |
| `region1_val.npy` | **OBSOLETE / EMPTY** | `(295, 0)` `float32` | `1858543beb49` | Unreferenced zero-column empty array |
| `region1_test.npy` | **OBSOLETE LEGACY** | `(295, 63)` `float32` | `b5cd6f28d5b8` | Unreferenced early `region1` split artifact |

- **Current Downstream References:** `Select-String` across `src/` confirms `trajectories.py` loads blocks exclusively via `region2_blocks.json` (`f"data/processed/{b['id']}_{split}.npy"`), and no current script uses `glob`/`listdir` on `data/processed/`.
- **Leakage Risk:** Active pipelines (`region2_dataset.npz`) were **not** contaminated by these files, but leaving `region2_b01_val.npy`, `region2_b02_train.npy`, and `region2_b07_train.npy` on disk creates a high risk of accidental cross-split leakage if any future script uses `glob("data/processed/region2_b*_train.npy")`.

---

## I. Code Quality and Reproducibility Issues

1. **[HIGH] Stale File Accumulation & Latent Cross-Split Leakage**  
   - **File / Function:** `src/make_splits.py` (module-level lines 46–51)  
   - **Evidence:** `np.save(f"data/processed/{b['id']}_{b['split']}.npy", arr)` writes new split files without clearing older `region2_b*_*.npy` files, leaving 3 stale files (`b01_val`, `b02_train`, `b07_train`) with conflicting split suffixes and identical hashes to active `b01_train`, `b02_val`, `b07_test`.  
   - **Expected Behaviour:** `data/processed/` should contain only the 12 active block `.npy` files matching `region2_blocks.json`.  
   - **Actual Behaviour:** 15 `region2_b*.npy` files exist (3 stale duplicates across opposite splits).  
   - **Recommended Correction:** Remove the 3 stale `region2_b*.npy` files (and obsolete `region1_*.npy` files), and update `make_splits.py` to remove existing `region2_b*_*.npy` files before writing new splits.

2. **[MEDIUM] Import-Time Side Effect in `src/dem_utils.py`**  
   - **File / Function:** `src/dem_utils.py` (`reproject_dem`, line 18)  
   - **Evidence:** Line 18 calls `reproject_dem("data/raw/region1.tif", "data/processed/region1_utm.tif")` unconditionally at top level without `if __name__ == "__main__":`.  
   - **Expected Behaviour:** Utility modules should be safe to import without overwriting files on disk.  
   - **Actual Behaviour:** `import dem_utils` immediately overwrites `data/processed/region1_utm.tif` with hardcoded `EPSG:32643`.  
   - **Recommended Correction:** Guard line 18 with `if __name__ == "__main__":` or remove/archive `dem_utils.py` in favor of `process_regions.py`.

3. **[MEDIUM] Extensionless Primary Reprojection Script (`src/process_regions`)**  
   - **File / Function:** `src/process_regions` (filename)  
   - **Evidence:** File lacks `.py` suffix; `Select-String` / IDEs / standard Python module imports (`import process_regions`) cannot treat it as a Python source file.  
   - **Expected Behaviour:** Standard `src/process_regions.py` script.  
   - **Actual Behaviour:** Named `src/process_regions` (runs only when explicitly passed to `python src/process_regions`).  
   - **Recommended Correction:** Rename `src/process_regions` to `src/process_regions.py` and update `README.md`.

4. **[MEDIUM] Hardcoded Paths, Missing Guards, and Disconnection from `configs/project_config.json`**  
   - **Files / Scope:** `src/process_regions`, `src/mask_sea.py`, `src/make_splits.py`, `src/inspect_dem.py`  
   - **Evidence:** All 4 scripts execute at module level (no `if __name__ == "__main__":`), hardcode relative paths like `"data/processed/region2_..."` (breaking if executed outside repo root), lack input-existence checks, and do not read `configs/project_config.json`. `mask_sea.py` and `make_splits.py` also omit `plt.close()`.  
   - **Expected Behaviour:** Modular `main()` functions reading config/CLI paths with `__main__` guards and proper figure cleanup.  
   - **Actual Behaviour:** Top-level scripts tied to working directory.  
   - **Recommended Correction:** Wrap execution blocks in `main()` + `if __name__ == "__main__":`, close matplotlib figures, and optionally read shared defaults from `configs/project_config.json`.

5. **[LOW] Roughness Metric Units & Comment Precision in `src/make_splits.py`**  
   - **File / Function:** `src/make_splits.py` (lines 26–27)  
   - **Evidence:** `gy, gx = np.gradient(blk)` omits pixel spacing (`30 m`), producing `metres per pixel` (`2.96–9.19`) rather than dimensionless slope (`m/m`), and `np.gradient` propagates `NaN`s around the ~0.1–0.3% missing border pixels in `b03`, `b04`, `b08`.  
   - **Expected Behaviour:** Either explicitly documented `m/px` proxy (as commented) or normalized by `RES=30`.  
   - **Actual Behaviour:** Consistent relative ranking (`m/px`), minor edge `NaN` shrinkage (`<0.3%`).  
   - **Recommended Correction:** Keep as-is if preserving exact `region2_blocks.json` split, or normalize by `30.0` if blocks are ever regenerated.

6. **[LOW] Duplicate `region1` Processing & Plot Overwriting**  
   - **Files:** `src/inspect_dem.py` (line 17) vs `src/process_regions` (line 53)  
   - **Evidence:** Both write `results/region1_dem.png` using different inputs (`region1.tif` vs `region1_utm.tif`).  
   - **Expected Behaviour:** Single authoritative script generating `region1_dem.png`.  
   - **Actual Behaviour:** Two overlapping legacy/current scripts.  
   - **Recommended Correction:** Archive or remove `src/inspect_dem.py` and `src/dem_utils.py` once `src/process_regions.py` is standardized.

---

## J. Phase 2 Completion Assessment

- **Overall Phase 2 Status:** **PARTIALLY COMPLETED** (Core preprocessing algorithms and `region2` artifacts are verified and mathematically reproducible, but stale cross-split `.npy` files, extensionless `src/process_regions`, import-time side effects in `src/dem_utils.py`, and roughness/elevation imbalance remain unresolved).
- **Evidence Summary:**
  - `region2_utm.tif` matches `calculate_default_transform(..., EPSG:32643, resolution=30)` (`tf_match=True`).
  - `region2_masked.tif` matches `mask_sea.py` identically (`exact_match=True`).
  - `region2_blocks.json` and active `region2_b00`–`b11` `.npy` files match `make_splits.py` identically (`exact_match=True`, `0` overlaps, `3,840 m` min gap).
  - `3` stale `region2_b*.npy` files and `3` obsolete `region1_*.npy` files remain in `data/processed/`, alongside `src/process_regions` (no `.py`) and `src/dem_utils.py` (top-level execution).

---

## K. Recommended Corrections (Do Not Execute Until Approved)

1. Delete stale files in `data/processed/`: `region2_b01_val.npy`, `region2_b02_train.npy`, `region2_b07_train.npy` (and legacy `region1_train.npy`, `region1_val.npy`, `region1_test.npy`).
2. Add stale-file cleanup to `src/make_splits.py` before saving new `region2_b*.npy` files (without changing `seed=42` split logic unless rebalancing is explicitly desired).
3. Rename `src/process_regions` to `src/process_regions.py`.
4. Add `if __name__ == "__main__":` guards (and `plt.close()`) to `src/dem_utils.py`, `src/mask_sea.py`, `src/make_splits.py`, and `src/process_regions.py` (or retire `dem_utils.py` / `inspect_dem.py`).
5. **Research decision needed before Phase 5:** Decide whether to keep the current `seed=42` block split (`train` roughness `4.99` vs `val` `6.02`, `test` `5.67`) or re-balance roughness/elevation strata (note: re-splitting would require regenerating `region2_dataset.npz`, `region2_conditions.npz`, and `baseline_test.csv`).

---

## L. Readiness for Phase 3

- **Data Readiness:** **Ready with minor cleanup.** The active `region2_masked.tif`, `region2_blocks.json`, and 12 active `region2_b*_*.npy` arrays are mathematically valid, overlap-free (`3,840 m` gap > `3,780 m` profile length), and free of coastal `<= 1.0 m` artifacts inside blocks.
- **Prerequisite Before Proceeding Further:** Clean up the 3 stale duplicate `region2_b*.npy` files so no downstream Phase 3–7 code can ever accidentally glob conflicting splits, and then proceed to the Phase 3 audit/corrections (including the `src/trajectories.py` lower-margin heading-skew bug identified earlier).

---

## Final Completion Checklist

- [x] **DEM reprojection verified** — *Verified and correct* (`EPSG:4326` -> `EPSG:32643`, `30 m`, bilinear, `tf_match=True`).
- [x] **Sea masking verified** — *Verified and correct* (`<= 1 m`, `> 5,000 px`, `10`-iter dilation; `region2_masked.tif` matches `mask_sea.py` pixel-for-pixel; `0` coastal artifacts inside blocks).
- [x] **Block dimensions verified** — *Verified and correct* (`12` blocks of `700 × 700` px = `21 km × 21 km`, all `valid >= 99.71%`).
- [x] **Spatial gaps verified** — *Verified and correct* (`0` overlaps; minimum gap `128 px` = `3,840 m` > `3,780 m` profile length).
- [x] **Geographic splits verified** — *Verified and correct* (`6` train, `3` val, `3` test; `region2_blocks.json` and active `.npy`s match `make_splits.py` identically).
- [x] **Spatial leakage investigated** — *Verified but needs correction* (no spatial leakage in `region2_blocks.json` or `trajectories.py`, but 3 stale duplicate `.npy` files create latent glob-leakage risk).
- [x] **Roughness distributions verified** — *Verified but needs review* (`train=4.99`, `val=6.02`, `test=5.67 m/px`; `train` smoother with coastal-plain blocks absent from `val`/`test`).
- [x] **Stale files investigated** — *Verified but needs correction* (`region2_b01_val.npy`, `region2_b02_train.npy`, `region2_b07_train.npy`, plus `region1_{train,val,test}.npy` identified).
- [x] **Reproducibility reviewed** — *Verified but needs correction* (`src/process_regions` missing `.py`, `src/dem_utils.py` import-time execution, hardcoded paths/missing `__main__` guards).
- [x] **All Phase 2 issues documented** — *Verified and correct*.

