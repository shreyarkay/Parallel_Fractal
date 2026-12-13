# PHASE 3 — PRE-IMPLEMENTATION READ-ONLY AUDIT

**Project:** Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation  
**Audit Scope:** `src/trajectories.py`, `src/noise.py`, `configs/project_config.json`, `data/processed/region2_blocks.json`, `data/processed/region2_dataset.npz`, `data/processed/region2_conditions.npz`, and downstream consumer `src/baselines.py`.  
**Audit Mode:** Strictly read-only. No scripts, datasets, or configurations were modified or regenerated.

---

## 1. Executive Summary

Following Phase 2 Stage B (`candidate_d_v1`), **the existing Phase 3 artifacts on disk (`region2_dataset.npz` and `region2_conditions.npz`) are stale and out-of-sync with `region2_blocks.json`**: they were generated on `2026-11-24` from the superseded Candidate A blocks and must be regenerated before Phase 4/5 work.

In addition, reproducible in-memory execution of `src/trajectories.py` against the active Candidate D blocks **confirmed a High-severity boundary sampling bug**: start coordinates `(rs, cs)` are sampled in `[0, size - MARGIN)` (`[0, 572)`) without a lower `MARGIN`. Consequently:
- **`13.04%` (`16,956 / 130,002`)** of attempted training queries and **`13.38%` (`65,670 / 490,776`)** of database grid candidates are rejected solely for stepping below index `0` (`rr < 0` or `cc < 0`).
- Headings `0°, 45°, 90°` (`0, 1, 2`) suffer **zero** boundary drops (`14.43%` of DB each), whereas heading `225°` (`5`) loses **`29.58%`** of positions (`10.16%` of DB), skewing all splits toward East/SE/South headings.
- Floating-point `np.cos(1.5 * np.pi) = -1.84e-16 < 0` drops an extra column (`333` DB profiles) at `c = 0` on heading `270°` (`6`).

In `src/noise.py`, Gaussian, bias, drift, and sparsification transforms are mathematically reproducible (`array_equal == True` for identical seeds), and `clean` arrays match `region2_dataset.npz` bit-for-bit. However, two methodological issues were verified: (1) `bias0` and `drift0` add `sigma=2.0 m` Gaussian noise (they are not zero-noise baselines), and (2) `val` and `test` conditions use identical RNG seeds (`corr = 1.00000000` between `val` and `test` noise tensors).

---

## 2. Existing Architecture

```text
data/processed/region2_blocks.json + region2_b{00..11}_{train,val,test}.npy
  |
  |  [src/trajectories.py]
  |    - load_blocks(split) -> reads region2_blocks.json & active .npy blocks
  |    - random_samples()   -> 100k train (seed=1), 3k val_q (seed=2), 3k test_q (seed=3)
  |    - build_database()   -> stride=4 px (120 m) grid across val/test blocks x 8 headings
  v
data/processed/region2_dataset.npz (20 arrays: train_*, val_q_*, val_db_*, test_q_*, test_db_*)
  |
  |  [src/noise.py]
  |    - degrade(X, sigma, bias, drift, keep, seed)
  |    - generates 18 val_* and 18 test_* arrays (clean, sigma0..20, keep100..25, bias0..20, drift0..20, combined)
  v
data/processed/region2_conditions.npz (36 arrays, shape (3000, 64) float32)
  |
  |  [src/baselines.py] (Phase 4 consumer) -> results/baseline_test.csv
```

- **Hardcoded Parameters vs. `configs/project_config.json`:** `src/trajectories.py` hardcodes `NAME="region2"`, `PX=30.0`, `N_SAMPLES=64`, `SPACING_M=60.0`, `N_HEAD=8`, `STRIDE=4`, `N_TRAIN=100_000`, `N_QUERY=3000`. All parameter values match `configs/project_config.json`, though the script does not yet read the config file.

---

## 3. Trajectory Sampling Audit

### 3.1 Parameters and Interpolation
- **Profile Geometry:** `N_SAMPLES = 64`, `SPACING_M = 60.0` (`SP = 2.0 px`), total profile span = `(64 - 1) × 60 m = 3,780 m` (`126.0` pixels).
- **Margins:** `MARGIN = ceil((64 - 1) * 2.0) + 2 = 128` pixels.
- **Headings:** `8` discrete headings (`0°, 45°, 90°, 135°, 180°, 225°, 270°, 315°`); `discrete_heading=False` is implemented in `random_samples()` (unused in `__main__`).
- **Interpolation:** `scipy.ndimage.map_coordinates(..., order=1, mode="constant", cval=np.nan)` — bilinear interpolation; `order=1` correctly prevents `NaN` bleeding across valid samples.
- **Coordinate System:** `XY` stores `[(b["row"] + rs)*30, (b["col"] + cs)*30]` (raster-origin metres, internally consistent between `*_q_xy` and `*_db_xy`, though distinct from UTM Easting/Northing).

### 3.2 Reproducible Test of the Lower-`MARGIN` Bug (Simulated In-Memory on Candidate D)

Running `trajectories.py`'s exact sampling logic in memory on Candidate D's active `12` blocks (without modifying any files) produced:

| Split & Mode | Attempted | Valid Kept | Rejected (Negative OOB `< 0`) | Rejected (`>= 700`) | Rejected (DEM `NaN`) |
|---|---:|---:|---:|---:|---:|
| `random_samples("train", seed=1)` | 130,002 | 112,889 (86.84%) -> sliced to 100,000 | **16,956 (13.04%)** | 0 | 157 (0.12%) |
| `random_samples("val", seed=2)` | 3,900 | 3,380 (86.67%) -> sliced to 3,000 | **520 (13.33%)** | 0 | 0 (0.00%) |
| `random_samples("test", seed=3)` | 3,900 | 3,359 (86.13%) -> sliced to 3,000 | **541 (13.87%)** | 0 | 0 (0.00%) |
| `build_database("val")` (`[0, 572)`) | 490,776 | 425,106 (86.62%) | **65,670 (13.38%)** | 0 | 0 (0.00%) |
| `build_database("test")` (`[0, 572)`) | 490,776 | 425,106 (86.62%) | **65,670 (13.38%)** | 0 | 0 (0.00%) |

**Root Cause:** `rs` and `cs` are sampled in `[0, 572)` rather than `[MARGIN, 572)` (or per-heading valid bounds). Profiles starting at `r < 126` or `c < 126` with `sin(th) < 0` or `cos(th) < 0` exit the `700 × 700` array below `0`, hit `cval=np.nan`, and are rejected; meanwhile `[572, 700)` is never sampled as a start location at all.

**Duplicates Check:** In existing `region2_dataset.npz`, `0` duplicate `(xy, head)` pairs exist in `train`, `val_q`, `test_q`, and `0` exact duplicate elevation vectors exist in `train_X`, `val_q_X`, `test_q_X`.

---

## 4. Heading Distribution Analysis

### 4.1 Measured Heading Skew (Existing `region2_dataset.npz` vs. Candidate D Simulation)

| Heading (`deg`) | Existing `train_head` (`N=100,000`) | Existing `val_db_head` (`N=425,106`) | Sim CandD `train` (`[0, 572)`) | Sim CandD `val/test DB` (`[0, 572)`) | Fix Opt1 DB (`[128, 572)`) | Fix Opt2 DB (`[0, 700)`) |
|---|---:|---:|---:|---:|---:|---:|
| `0 (0° E)` | 14,152 (14.15%) | 61,347 (14.43%) | 14.18% | 61,347 (14.43%) | **36,963 (12.50%)** | 75,600 (13.03%) |
| `1 (45° SE)` | 14,398 (14.40%) | 61,347 (14.43%) | 14.39% | 61,347 (14.43%) | **36,963 (12.50%)** | 70,227 (12.11%) |
| `2 (90° S)` | 14,501 (14.50%) | 61,347 (14.43%) | 14.46% | 61,347 (14.43%) | **36,963 (12.50%)** | 75,600 (13.03%) |
| `3 (135° SW)` | 11,974 (11.97%) | 51,480 (12.11%) | 12.01% | 51,480 (12.11%) | **36,963 (12.50%)** | 69,768 (12.03%) |
| `4 (180° W)` | 11,053 (11.05%) | 47,619 (11.20%) | 11.08% | 47,619 (11.20%) | **36,963 (12.50%)** | 75,075 (12.94%) |
| `5 (225° NW)` | 10,444 (10.44%) | 43,200 (10.16%) | 10.38% | 43,200 (10.16%) | **36,963 (12.50%)** | 69,312 (11.95%) |
| `6 (270° N)` | 11,293 (11.29%) | 47,286 (11.12%) | 11.25% | 47,286 (11.12%) | **36,963 (12.50%)** | 74,646 (12.87%) |
| `7 (315° NE)` | 12,185 (12.18%) | 51,480 (12.11%) | 12.24% | 51,480 (12.11%) | **36,963 (12.50%)** | 69,768 (12.03%) |
| **Total DB** | — | **425,106** | — | **425,106** | **295,704 (100% valid)** | **579,996 (78.91% valid)** |

- Notice `heading 6` (`47,286`) loses `333` more DB entries than `heading 4` (`47,619`) because `np.cos(1.5 * np.pi) = -1.84e-16 < 0`, making `cc < 0` at `c = 0`.
- **Audit Visualizations (saved in scratch directory):**
  - [01_heading_skew_comparison.png](file:///c:/Users/ASUS/.gemini/antigravity/brain/100fb0da-13c6-4f5e-ac9b-9c83563a4b39/scratch/phase3_audit/01_heading_skew_comparison.png)
  - [02_spatial_start_coverage.png](file:///c:/Users/ASUS/.gemini/antigravity/brain/100fb0da-13c6-4f5e-ac9b-9c83563a4b39/scratch/phase3_audit/02_spatial_start_coverage.png)

---

## 5. Noise Implementation Audit

Inspecting `src/noise.py` and `data/processed/region2_conditions.npz` confirmed:

| Transform / Condition | Implementation & Units | Verified Measurements on `region2_conditions.npz` |
|---|---|---|
| `add_gaussian(X, sigma)` | `N(0, sigma)` i.i.d. per sample (m) | `sigma0` = exact `clean`; `sigma1/5/20` RMSE = `1.0004 / 4.9880 / 20.0101 m` |
| `add_bias(X, bias_std)` | Constant per-profile offset `~ N(0, bias_std)` (m); `bias{0,5,20}` also pass `sigma=2` | **`bias0` RMSE = `2.0075 m`** (`sigma=2`); `bias5` = `5.4130 m`; `bias20` = `19.8202 m` |
| `add_drift(X, drift_m)` | Linear ramp `~ N(0, drift_m) * linspace(0,1,64)` (m); `drift{0,5,20}` also pass `sigma=2` | **`drift0` RMSE = `1.9950 m`** (`sigma=2`); `drift5` = `3.5122 m`; `drift20` = `11.6879 m` |
| `sparsify(X, keep_frac)` | Keeps endpoints `0` & `63` + `k-2` inner points (`k=round(64*keep_frac)`), linear `np.interp` | `keep100` = exact `clean`; `keep75/50/25` RMSE = `2.7436 / 6.1907 / 14.7345 m` |
| `combined` | `sigma=5, bias=5, drift=5, keep=0.5, seed=500` | `test_combined` RMSE = `9.6237 m` (`val_combined` = `9.5903 m`) |

- **Clean vs. Noisy Separation:** Verified `np.array_equal(c['test_clean'], d['test_q_X']) == True` and `np.array_equal(c['val_clean'], d['val_q_X']) == True`.
- **Reproducibility:** `degrade(test_q_X, sigma=5, seed=105)` matched `c['test_sigma5']` bit-for-bit (`array_equal == True`).
- **Identical `val` / `test` Seeds:** `noise.py` uses identical seeds (`100+s`, `200+int(k*100)`, `300+b`, `400+dr`, `500`) for both `val` and `test`. Direct comparison confirmed `corr(val_diff, test_diff) == 1.00000000` (`max_abs <= 0.000122 m`, float32 ULP only).
- **Train vs. Val/Test:** `region2_conditions.npz` applies only to `val` and `test` queries (`train_X` in `region2_dataset.npz` is clean; online training augmentation belongs to Phase 5).
- **Redundant Keys:** `sigma0` and `keep100` are bit-identical to `clean`.

---

## 6. Data Leakage Analysis

- **Cross-Split Separation:** In Candidate D (`region2_blocks.json`), every train/val/test block is `700 × 700` px separated by `>= 128 px = 3,840 m` gaps (`0` overlaps).
- **Profile Length Compliance:** Every sampled profile has span `(64 - 1) × 60 m = 3,780 m < 3,840 m` and is evaluated strictly inside single-block arrays (`arr` of shape `(700, 700)`). **No profile can cross a block boundary or leak across train/val/test splits.**
- **Existing On-Disk Leak/Mismatch Warning:** Existing `region2_dataset.npz` on disk was generated from Candidate A (`train` in `b00,b01,b04,b05,b09,b10`; `val` in `b02,b06,b11`; `test` in `b03,b07,b08`). Using the existing `region2_dataset.npz` alongside Candidate D `region2_blocks.json` would mix Candidate A and Candidate D block identities (**critical synchronization mismatch**).

---

## 7. Candidate D Compatibility & Statistical Comparison

- **`load_blocks(split)` Compatibility:** Verified `src.trajectories.load_blocks` reads Candidate D's `region2_blocks.json` and loads `6` train, `3` val, `3` test `(700, 700)` arrays with zero code errors.
- **Profile Elevation & Roughness Comparison (Existing Stale `CandA` vs. Simulated `CandD Opt1`):**

| Split | Existing `CandA` Elev `p10/p50/p90` (m) | Sim `CandD Opt1` Elev `p10/p50/p90` (m) | Existing `CandA` Detrended Std `p10/p50/p90` (m) | Sim `CandD Opt1` Detrended Std `p10/p50/p90` (m) |
|---|---:|---:|---:|---:|
| **Train (`100k`)** | `32.7 / 189.6 / 837.1` | **`49.7 / 586.0 / 761.8`** | `7.8 / 17.0 / 57.8` | **`8.1 / 19.4 / 68.9`** |
| **Val (`3k`)** | `460.8 / 670.4 / 967.9` | **`38.2 / 679.7 / 817.2`** | `10.2 / 26.1 / 79.1` | **`9.1 / 22.9 / 55.7`** |
| **Test (`3k`)** | `103.8 / 608.2 / 789.1` | **`46.2 / 633.2 / 858.6`** | `9.3 / 24.5 / 72.9` | **`8.2 / 16.2 / 54.8`** |

See [03_profile_distributions_candA_vs_candD.png](file:///c:/Users/ASUS/.gemini/antigravity/brain/100fb0da-13c6-4f5e-ac9b-9c83563a4b39/scratch/phase3_audit/03_profile_distributions_candA_vs_candD.png) for visual comparison.

---

## 8. Identified Bugs and Limitations

### Confirmed Bugs
1. **[HIGH] Missing Lower `MARGIN` in `src/trajectories.py` (`random_samples`, L41–42; `build_database`, L61)**
   - **Root cause:** Start positions `(rs, cs)` span `[0, size - MARGIN)` (`[0, 572)`), leaving zero margin for negative `sin(th)` / `cos(th)` directions.
   - **Evidence:** Drops `13.04%–13.87%` of random queries and `13.38%` (`65,670 / 490,776`) of DB candidates; heading `5` drops `29.58%` while headings `0–2` lose `0%`.
2. **[LOW] Floating-Point Cosine Edge Drop in `src/trajectories.py` (`HEADINGS` / `sample_profiles`, L11, L29)**
   - **Root cause:** `np.cos(1.5 * np.pi) = -1.84e-16 < 0`, causing `cc < 0` at `c = 0` on heading `6` (`270°`), dropping `333` extra DB profiles vs heading `4`.

### Potential Methodological Concerns & Limitations
3. **[MEDIUM] Stale Phase 3 Artifacts Out of Sync with Candidate D (`region2_dataset.npz`, `region2_conditions.npz`)** — Generated from Candidate A; full regeneration required.
4. **[MEDIUM] Identical `val`/`test` RNG Seeds in `src/noise.py` (L59–67)** — `val` and `test` share exact noise draws (`corr = 1.0`). Separate seed offsets (e.g., `+1000` for `test`) eliminate coupled noise realizations.
5. **[MEDIUM] Counter-Intuitive `bias0` / `drift0` Naming in `src/noise.py` (L62–65)** — Both apply `sigma=2` m Gaussian noise (`RMSE ≈ 2.0 m`). Keep `sigma=2` if intended as the `bias`/`drift` sweep baseline (matching `baselines.py`), or document clearly / rename (`bias0_s2`) so readers do not mistake `bias0` for zero-noise.
6. **[MEDIUM] Hardcoded Parameters & No `__main__` Guard Isolation / `project_config.json` Integration** — Neither `trajectories.py` nor `noise.py` reads `configs/project_config.json` yet.
7. **[LOW] `sparsify()` Python Loop Speed (`src/noise.py`, L29–34)** — Fast enough for `3,000` offline queries, but unsuitable if reused unvectorized for online Phase 5 CNN batch augmentation.

---

## 9. Recommended Corrections

| Issue | Target File & Function | Recommended Fix | Artifact Regeneration Required? |
|---|---|---|---|
| **1. Heading skew & lower `MARGIN` bug** | `src/trajectories.py` (`random_samples`, `build_database`, `HEADINGS`) | **Recommended (`Opt1`):** Sample `rs, cs` symmetrically in `[MARGIN, size - MARGIN)` (`[128, 572)`) -> exact **12.50%** per heading, `0` OOB drops, `295,704` DB entries per split.<br>**Alternative (`Opt2`):** Sample full `[0, size)` grid + heading-aware valid box (`~580k` DB, ~12–13% per heading) with snapped `cos`/`sin` (`1e-12` tolerance). | **Yes** (`region2_dataset.npz`, `region2_conditions.npz`, `baseline_test.csv`) |
| **2. Float cosine `<0` edge drop** | `src/trajectories.py` (`sample_profiles` / `HEADINGS`) | Eliminated automatically by `Opt1` (`c >= 128`), or snap `abs(val) < 1e-12` to `0.0` if `Opt2` is chosen. | Included above |
| **3. Shared `val`/`test` noise seeds** | `src/noise.py` (`__main__`) | Offset `test` seed by `+1000` relative to `val` (e.g., `seed_base + (1000 if split == "test" else 0)`) so `val` and `test` have independent noise draws. | **Yes** (`region2_conditions.npz`, `baseline_test.csv`) |
| **4. `bias0`/`drift0` documentation** | `src/noise.py` & `DATASET_METADATA.md` | Keep `sigma=2` m baseline behavior (so `baselines.py` sweep comparisons remain valid) and document explicitly in code/metadata, OR test `sigma=0` separately if desired. | Only if values change |
| **5. Config integration** | `src/trajectories.py`, `src/noise.py` | Load `main_dataset`, paths, `N_SAMPLES`, `SPACING_M`, `STRIDE`, `N_HEAD` from `configs/project_config.json` via `dem_utils.load_project_config()`, and add `main()` guards. | No change to math |

---

## 10. Proposed Implementation Sequence (Upon Your Approval)

1. **Back up existing Phase 3 artifacts** (`src/trajectories.py`, `src/noise.py`, `region2_dataset.npz`, `region2_conditions.npz`, `results/baseline_test.csv`) + SHA-256 manifest.
2. **Update `src/trajectories.py`** with the approved boundary fix (`Opt1` `[MARGIN, size - MARGIN)` recommended, or `Opt2`) and `project_config.json` integration.
3. **Update `src/noise.py`** with independent `val`/`test` RNG seeds and `project_config.json` integration.
4. **Run `python src/trajectories.py`** to regenerate `data/processed/region2_dataset.npz` on Candidate D blocks.
5. **Run `python src/noise.py`** to regenerate `data/processed/region2_conditions.npz`.
6. **Verify all Phase 3 acceptance criteria** (without modifying Phase 4 `baselines.py` until Phase 4).

---

## 11. Validation and Acceptance Criteria (For Post-Implementation Check)

- `train_X` `(100000, 64)`, `val_q_X` `(3000, 64)`, `test_q_X` `(3000, 64)` with `0` NaNs and `0` duplicates.
- Exact Candidate D block coordinates (`val_q` in `b01, b06, b10`; `test_q` in `b02, b05, b09`).
- Heading counts balanced (`12.5% ± 0.5%` for `Opt1` random queries; exact `12.50%` across all 8 headings in `val_db`/`test_db` for `Opt1`).
- Zero cross-split coordinate leakage (`min_dist >= 3,840 m > 3,780 m`).
- `region2_conditions.npz` contains all `36` `(3000, 64)` arrays, `test_clean == test_q_X`, `val_clean == val_q_X`, independent `val` vs `test` noise realizations, and verified noise RMSEs.

**STOPPED AT AUDIT.** Awaiting your approval before implementing Phase 3 corrections (please confirm **`Opt1` `[MARGIN, size - MARGIN)`** vs **`Opt2` full-block**, and whether to separate `val`/`test` noise seeds in `src/noise.py`).

