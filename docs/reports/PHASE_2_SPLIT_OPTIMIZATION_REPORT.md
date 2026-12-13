# PHASE 2 — SPLIT OPTIMIZATION AND PREPROCESSING IMPROVEMENT REPORT (STAGE A)

**Project:** Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation  
**Stage:** Stage A — Read-Only Analysis and Alternative Split Comparison  
**Status:** Awaiting user approval before Stage B implementation. Active datasets, `region2_blocks.json`, `region2_dataset.npz`, `region2_conditions.npz`, `baseline_test.csv`, and source scripts remain unmodified.

---

## 1. Existing Split Analysis

### 1.1 Current Algorithm (`src/make_splits.py`)
1. Loads `data/processed/region2_masked.tif` (`3320 × 3254` px, `30 m` UTM Zone 43N, `nodata=-9999.0`).
2. Steps a `700 × 700` pixel (`21 km × 21 km`) window at stride `B + G = 700 + 128 = 828` pixels (`24.84 km`), yielding a `4 × 4` grid (`r, c ∈ {0, 828, 1656, 2484}`).
3. Rejects the `4` coastal `c = 0` cells (`valid = 13.21%–84.75% < 95%`), retaining `12` inland blocks (`valid = 99.71%–100.00%`).
4. Computes block roughness `np.nanmean(np.hypot(*np.gradient(blk)))` in `m/pixel`, sorts the `12` blocks from smoothest (`b00 = 2.9598`) to steepest (`b11 = 9.1886`), splits them into `3` strata of `4` blocks (`np.array_split`), and uses `np.random.default_rng(42)` to assign `1` test, `1` val, and `2` train blocks per stratum.

### 1.2 Physiographic Layout of the 12 Valid Blocks
Across the Western Ghats DEM, the `3` longitude columns correspond to distinct terrain regimes:
- **Western Coastal Plain / Foothills (`col = 828`):** `b00` (`elev=49.2 m, rough=2.96`), `b01` (`elev=68.4 m, rough=3.30`), `b05` (`elev=88.3 m, rough=4.38`), `b08` (`elev=434.2 m, rough=6.91`).
- **Escarpment Transition (`col = 1656`):** `b04` (`elev=656.6 m, rough=4.24`), `b02` (`elev=640.7 m, rough=4.08`), `b10` (`elev=681.7 m, rough=8.12`), `b07` (`elev=345.6 m, rough=5.88`).
- **Eastern Plateau & High Ghats (`col = 2484`):** `b03` (`elev=688.6 m, rough=4.23`), `b06` (`elev=715.5 m, rough=4.79`), `b09` (`elev=855.3 m, rough=6.92`), `b11` (`elev=676.7 m, rough=9.19`).

### 1.3 Deficiencies of the Existing Split (Candidate A)
- **Coastal Plain Concentration in Training:** All `3` low-elevation coastal plain blocks (`b00`, `b01`, `b05`) were assigned to `train`, pulling `train` mean elevation down to `399.8 m` (median `208.0 m`) vs global `491.7 m` (median `627.2 m`).
- **Zero Coastal Representation in Validation:** `val` (`b02`, `b06`, `b11`) has `0` blocks in `col = 828` (lowest elevation `90.5 m`, mean `677.7 m`, median `668.0 m`). Because flat coastal profiles cause the highest matching ambiguity under noise, `val`-based checkpoint selection (`val_sigma5`) under-weights flat-terrain discrimination relative to `test` (`b08` in `col = 828`).
- **Roughness Range Extrapolation:** `val` contains the single most rugged block (`b11 = 9.1886 m/px`), exceeding `train`'s maximum (`8.1183 m/px`), while `train` has the lowest mean roughness (`4.9868` vs `6.0217` val and `5.6716` test).
- **Spatial Clustering:** `train` has `4` orthogonally adjacent same-split pairs (all `3` lower coastal blocks `b05–b00–b01` stacked together plus `b10–b09`).

---

## 2. Candidate Split Allocations (Exhaustive Search Over All 18,480 Partitions)

All `C(12, 6) × C(6, 3) = 18,480` partitions of the `12` valid `700 × 700` blocks (`6` train, `3` val, `3` test) were exhaustively evaluated using terrain and geographic metrics only (no baseline or model performance metrics used). Every single partition inherently preserves `>= 99.71%` valid pixels, `0` block overlap, and `>= 128 px` (`3,840 m`) cross-split spatial separation.

### Scoring Method (Transparent Terrain Balance Objective)
Using global reference statistics across all `12` valid blocks (`elev_mean = 491.69 m`, `elev_med = 627.20 m`, `elev_std = 337.58 m`; `rough_mean = 5.4167 m/px`, `rough_med = 4.5863 m/px`, `rough_std = 1.8876 m/px`), we define two dimensionless split-imbalance scores (averaged equally over `train`, `val`, `test`; lower = closer to global terrain distribution):

- **Roughness Imbalance (`rough_err`):**
  `mean_s( |rough_mean_s - g_rm| / g_rm + 0.5 * |rough_std_s - g_rs| / g_rs + 0.5 * |rough_med_s - g_rmed| / g_rm )`
- **Elevation Imbalance (`elev_err`):**
  `mean_s( |elev_mean_s - g_em| / g_em + 0.5 * |elev_std_s - g_es| / g_es + 0.5 * |elev_med_s - g_em| / g_em )`
- **Joint Terrain Score:** `joint = rough_err + elev_err` (equal 50/50 weight between roughness distribution match and elevation distribution match).
- **Geographic Dispersion Metrics:**
  - `geo_col_ok`: `True` iff `train` has `(2, 2, 2)` and `val`/`test` each have `(1, 1, 1)` blocks across the 3 E–W columns (`col = 828, 1656, 2484`).
  - `adj_same`: total count of orthogonally adjacent (`128 px` across-gap) block pairs belonging to the *same* split (`0` = pure checkerboard dispersion).

### Candidate Strategies Selected

| Candidate | Strategy | Train (6 blocks) | Val (3 blocks) | Test (3 blocks) |
|---|---|---|---|---|
| **A (Baseline)** | Existing (`seed=42`) | `b00, b01, b04, b05, b09, b10` | `b02, b06, b11` | `b03, b07, b08` |
| **B** | Roughness-Balanced (`min rough_err + 0.1*elev_err`) | `b01, b03, b04, b06, b08, b11` | `b00, b07, b09` | `b02, b05, b10` |
| **C** | Elevation-Balanced (`min elev_err + 0.1*rough_err`) | `b03, b04, b05, b07, b08, b11` | `b00, b02, b09` | `b01, b06, b10` |
| **D** | Joint Terrain-Balanced (`min (rough_err + elev_err)`) | `b00, b03, b04, b07, b08, b11` | `b01, b06, b10` | `b02, b05, b09` |
| **E** | Geography-First (`geo_col_ok`, 3 distinct rows in val/test, `adj_same=0`, then `min joint`) | `b00, b02, b03, b07, b08, b09` | `b04, b05, b11` | `b01, b06, b10` |

*(Note: Swapping `val` and `test` in Candidate E gives an equally valid symmetric zero-adjacency split; `test = [b01, b06, b10]` was placed in `test` because its roughness mean `5.404` and elevation mean `488.6 m` match the global region within `< 0.7%`.)*

---

## 3. Comprehensive Comparison Tables

### 3.1 Summary Scores & Geographic Separation

| Candidate | `rough_err` ↓ | `elev_err` ↓ | `joint` ↓ | `geo_col_ok` | Same-Split Adj Pairs (`adj_same`) | Min Cross-Split Gap |
|---|---:|---:|---:|:---:|---:|---:|
| **A: Existing** | 0.2490 | 0.4349 | 0.6838 | No (`val` missing col 1) | 5 (4 train, 1 val, 0 test) | 128 px (3,840 m) |
| **B: Roughness-Bal** | **0.1258** | 0.3359 | 0.4618 | No (`test` missing col 3) | 5 (3 train, 0 val, 2 test) | 128 px (3,840 m) |
| **C: Elevation-Bal** | 0.1782 | **0.0644** | 0.2426 | **Yes** | 4 (4 train, 0 val, 0 test) | 128 px (3,840 m) |
| **D: Joint Terrain** | 0.1701 | 0.0694 | **0.2395** | **Yes** | 4 (3 train, 0 val, 1 test) | 128 px (3,840 m) |
| **E: Geography-First** | 0.1923 | **0.0634** | 0.2557 | **Yes** | **0** (0 train, 0 val, 0 test) | 128 px (3,840 m) |

### 3.2 Detailed Terrain Statistics Across Splits

| Candidate | Split | Col Counts `(C1,C2,C3)` | Elev Mean (m) | Elev Med (m) | Elev Std (m) | Elev Min / Max (m) | Rough Mean (m/px) | Rough Med (m/px) | Rough Std (m/px) | Rough Min / Max (m/px) |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Global (All 12)** | All | `(4, 4, 4)` | **491.7** | **627.2** | **337.6** | 1.2 / 1787.6 | **5.417** | **4.586** | **1.888** | 2.960 / 9.189 |
| **A: Existing** | Train | `(3, 2, 1)` | 399.8 | 208.0 | 360.8 | 1.2 / 1653.5 | 4.987 | 4.311 | 1.889 | 2.960 / 8.118 |
| **A: Existing** | Val | `(0, 1, 2)` | 677.7 | 668.0 | 231.4 | 90.5 / 1715.1 | 6.022 | 4.793 | 2.258 | 4.084 / 9.189 |
| **A: Existing** | Test | `(1, 1, 1)` | 489.4 | 606.9 | 300.6 | 21.0 / 1787.6 | 5.672 | 5.881 | 1.103 | 4.228 / 6.906 |
| **B: Roughness-Bal** | Train | `(2, 1, 3)` | 540.0 | 639.8 | 301.2 | 2.0 / 1715.1 | 5.443 | 4.517 | 2.004 | 3.302 / 9.189 |
| **B: Roughness-Bal** | Val | `(1, 1, 1)` | 416.7 | 129.4 | 407.0 | 1.5 / 1787.6 | 5.253 | 5.881 | 1.676 | 2.960 / 6.919 |
| **B: Roughness-Bal** | Test | `(1, 2, 0)` | 470.2 | 626.1 | 313.0 | 1.2 / 1475.7 | 5.527 | 4.380 | 1.836 | 4.084 / 8.118 |
| **C: Elevation-Bal** | Train | `(2, 2, 2)` | 481.6 | 598.8 | 330.9 | 1.2 / 1787.6 | 5.804 | 5.130 | 1.809 | 4.228 / 9.189 |
| **C: Elevation-Bal** | Val | `(1, 1, 1)` | 515.1 | 641.2 | 354.7 | 1.5 / 1653.5 | 4.654 | 4.084 | 1.666 | 2.960 / 6.919 |
| **C: Elevation-Bal** | Test | `(1, 1, 1)` | 488.6 | 658.9 | 332.1 | 2.0 / 1475.7 | 5.404 | 4.793 | 2.013 | 3.302 / 8.118 |
| **D: Joint Terrain** | Train | `(2, 2, 2)` | **475.1** | **597.8** | **336.4** | 1.5 / 1787.6 | **5.568** | **5.061** | **2.056** | **2.960 / 9.189** |
| **D: Joint Terrain** | Val | `(1, 1, 1)` | **488.6** | **658.9** | **332.1** | 2.0 / 1475.7 | **5.404** | **4.793** | **2.013** | 3.302 / 8.118 |
| **D: Joint Terrain** | Test | `(1, 1, 1)` | **528.1** | **641.7** | **342.5** | 1.2 / 1653.5 | **5.128** | **4.380** | **1.272** | 4.084 / 6.919 |
| **E: Geo-First** | Train | `(2, 2, 2)` | 502.3 | 627.4 | 329.0 | 1.5 / 1787.6 | 5.163 | 5.055 | 1.502 | 2.960 / 6.919 |
| **E: Geo-First** | Val | `(1, 1, 1)` | 473.7 | 586.1 | 358.4 | 1.2 / 1715.1 | 5.937 | 4.380 | 2.300 | 4.242 / 9.189 |
| **E: Geo-First** | Test | `(1, 1, 1)` | 488.6 | 658.9 | 332.1 | 2.0 / 1475.7 | 5.404 | 4.793 | 2.013 | 3.302 / 8.118 |

---

## 4. Spatial Leakage Verification

All candidates A–E use the exact same `12` fixed `700 × 700` pixel blocks (`region2_b00`–`region2_b11`) separated by `128`-pixel (`3,840 m`) orthogonal gaps (`>= 181 px = 5,431 m` diagonally). Since every `64`-sample profile spans `(64 - 1) × 60 m = 3,780 m < 3,840 m`, **zero spatial overlap or cross-split profile crossing is possible under any of Candidates A–E**.

---

## 5. Temporary Visualizations Generated

All temporary analysis plots were saved outside the active `results/` directory so no existing project figures were modified:
- [01_dem_blocks_overview.png](file:///c:/Users/ASUS/.gemini/antigravity/brain/100fb0da-13c6-4f5e-ac9b-9c83563a4b39/scratch/phase2_analysis/01_dem_blocks_overview.png) — Masked `region2` DEM with all `12` candidate blocks annotated by block ID, mean elevation, and mean roughness.
- [02_split_maps_comparison.png](file:///c:/Users/ASUS/.gemini/antigravity/brain/100fb0da-13c6-4f5e-ac9b-9c83563a4b39/scratch/phase2_analysis/02_split_maps_comparison.png) — Side-by-side geographic map of Existing Split (A) vs Candidates B, C, D, and E.
- [03_roughness_distributions.png](file:///c:/Users/ASUS/.gemini/antigravity/brain/100fb0da-13c6-4f5e-ac9b-9c83563a4b39/scratch/phase2_analysis/03_roughness_distributions.png) — Train/Val/Test block roughness distributions across all 5 candidates.
- [04_elevation_distributions.png](file:///c:/Users/ASUS/.gemini/antigravity/brain/100fb0da-13c6-4f5e-ac9b-9c83563a4b39/scratch/phase2_analysis/04_elevation_distributions.png) — Train/Val/Test pixel-level elevation distributions across all 5 candidates.

---

## 6. Research Validity Assessment

1. **Is the existing split scientifically defensible?**  
   **Yes.** It has zero spatial overlap (`3,840 m` gap > `3,780 m` profile length), uses a reproducible `seed=42` roughness-stratified algorithm, and its `test` split already spans all three E–W columns (`b08, b07, b03`) with mean elevation `489.4 m` (matching global `491.7 m`).
2. **Is the current terrain imbalance a serious concern?**  
   **Moderately serious for CNN training & validation selection, minor for test representativeness.** In Candidate A, `val` contains *zero* coastal-plain blocks (`cols=(0,1,2)`, `elev_mean=677.7 m`, `rough_mean=6.02`), whereas `test` contains coastal/foothill terrain (`b08`) and `train` is heavily skewed toward coastal plains (`median=208.0 m`, `rough_mean=4.99`). Consequently, `val`-based checkpoint selection (`val_sigma5`) can misrank models on flat-terrain ambiguity, and `val`/`test` include steeper terrain (`b11=9.19`) than `train` (`max=8.12`).
3. **Can terrain balance be improved without sacrificing geographic independence?**  
   **Yes.** Exhaustive search proves that both **Candidate D** (`joint = 0.2395`) and **Candidate E** (`joint = 0.2557`, `adj_same = 0`) cut terrain imbalance by **~63%–65%** while maintaining the exact `128 px` (`3,840 m`) cross-split gap and achieving `(2,2,2)/(1,1,1)/(1,1,1)` E–W physiographic coverage.
4. **Would a new split make the test set more representative?**  
   **Yes—especially together with validation.** Candidate D and Candidate E align `train`, `val`, and `test` elevation IQRs (`~100–750 m`), elevation means (`474–528 m` vs global `491.7 m`), and roughness means (`5.13–5.94` vs global `5.42 m/px`), and give `val` proper coastal representation.
5. **Could a more balanced split make the evaluation artificially easy?**  
   **No.** Spatial separation (`3,840 m` gap) is unchanged, and adding coastal-plain representation to `val` while preserving flat/moderate/rugged blocks in `test` actually *prevents* `val` from ignoring flat-terrain matching failures. Note: in Candidate D, `test` (`[4.084, 6.919]`) excludes the single smoothest (`b00=2.96`) and single steepest (`b11=9.19`) blocks so `train` covers the extremes (`[2.960, 9.189]`), whereas in Candidate E, `test` spans `[3.302, 8.118]` (mean `5.404`, closer to global `5.417`) while `val` holds `b11=9.19`.
6. **Should we retain the existing split or adopt an alternative?**  
   **Adopt Candidate D (or Candidate E if zero same-split adjacency is prioritized)—before Phase 5 CNN training.** Because `trajectories.py` already has a High-severity lower-margin heading-skew bug requiring regeneration of `region2_dataset.npz`, `region2_conditions.npz`, and final `N_Q=3000` `baseline_test.csv` anyway, switching to an improved split *now* carries zero wasted CNN work!
7. **What is the recommended split and why?**  
   **Primary Recommendation: Candidate D (`Joint Terrain-Balanced`)**  
   - `train`: `region2_b00, region2_b03, region2_b04, region2_b07, region2_b08, region2_b11`  
   - `val`:   `region2_b01, region2_b06, region2_b10`  
   - `test`:  `region2_b02, region2_b05, region2_b09`  
   **Rationale:** Best overall terrain match (`joint = 0.2395` vs `0.6838` existing), balanced `(2,2,2)/(1,1,1)/(1,1,1)` E–W column coverage across coastal/escarpment/plateau zones, `val` has `0` adjacent pairs (`3.30–8.12`, mean `5.404`, elev `488.6 m`), and `train` spans the complete global roughness (`2.960–9.189 m/px`) and elevation (`1.5–1787.6 m`) envelope so CNNs do not extrapolate outside training roughness extremes.  
   **Runner-Up Option: Candidate E (`Geography-First`)** if you want `0` same-split adjacency across all three splits (`adj_same = 0`), trading off `b11=9.19` moving into `val` (`train` max `6.92`).

---

## 7. Explicit Stage B Implementation Plan (Pending Your Approval)

If you approve **Candidate D** (or **Candidate E**, or retaining **Candidate A**):
1. **Create Backup:** Copy existing `data/processed/region2_blocks.json`, `region2_b*.npy`, `region1_*.npy`, and original Phase 2 scripts into a timestamped backup folder outside active data loading paths (or `backups/phase2_pre_cleanup/`).
2. **Stale File Cleanup:** Record full manifest (sizes, SHA-256 hashes, timestamps), verify zero references, and delete the 3 stale `region2_b{01_val,02_train,07_train}.npy` files and 3 legacy `region1_{train,val,test}.npy` files. Update `make_splits.py` to purge old `region2_b*_*.npy` before writing.
3. **Preprocessing Code Cleanup:**
   - Rename `src/process_regions` → `src/process_regions.py` and update `README.md`.
   - Remove import-time execution from `src/dem_utils.py` (`if __name__ == "__main__":` guard).
   - Wrap `process_regions.py`, `mask_sea.py`, `make_splits.py`, and `inspect_dem.py` in `main()` + `if __name__ == "__main__":`, load shared paths/parameters from `configs/project_config.json` with validation, and close matplotlib figures.
4. **Apply Approved Split:**
   - If **Candidate D** or **Candidate E** is approved: implement deterministic joint/geographic block assignment in `make_splits.py` (with `split_version` metadata), regenerate `region2_blocks.json`, `region2_b*_*.npy`, and `results/region2_splits.png`, and update `data/DATASET_METADATA.md`. *(Note: Phase 3 `region2_dataset.npz`, `region2_conditions.npz`, and Phase 4 `baseline_test.csv` would subsequently be regenerated in Phase 3/4.)*
   - If **Candidate A** is retained: keep `region2_blocks.json` and the 12 active `.npy` files unchanged and apply only steps 1–3.
5. **Final Validation & Report:** Verify all 12 checks from Section 10 and deliver `PHASE_2_IMPLEMENTATION_REPORT.md`.

**STOPPED AT STAGE A.** Please reply with which option you approve for Stage B:
- **Option 1:** Adopt **Candidate D (Joint Terrain-Balanced)** + code/stale-file cleanup *(Recommended)*
- **Option 2:** Adopt **Candidate E (Geography-First, Zero-Adjacency)** + code/stale-file cleanup
- **Option 3:** Retain **Candidate A (Existing Split)** + code/stale-file cleanup only

