# PHASE 2 — IMPLEMENTATION REPORT (STAGE B: CANDIDATE D & CODE CLEANUP)

**Project:** Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation  
**Split Version:** `candidate_d_v1` (`candidate_d_joint_terrain_balanced`)  
**Scope:** Phase 2 Stage B only. Phase 3–8 scripts (`src/trajectories.py`, `src/noise.py`, `src/baselines.py`), Phase 3–4 datasets/results, and CNN components were left strictly untouched.

---

## 1. Implementation Summary

Candidate D (`Joint Terrain-Balanced`) was implemented algorithmically in `src/make_splits.py` and verified against the exact approved assignments:
- **Train (`6` blocks):** `region2_b00`, `region2_b03`, `region2_b04`, `region2_b07`, `region2_b08`, `region2_b11`
- **Validation (`3` blocks):** `region2_b01`, `region2_b06`, `region2_b10`
- **Test (`3` blocks):** `region2_b02`, `region2_b05`, `region2_b09`

No deviations from the approved assignments occurred. Every `region2_b{00..11}_{split}.npy` array, `data/processed/region2_blocks.json`, and `results/region2_splits.png` was regenerated under `candidate_d_v1`.

---

## 2. Backup, Quarantine, and SHA-256 Verification

### 2.1 Pre-Change Backup (`backups/phase2_candidate_a_20261126/`)
Before modifying any files, **27** original Phase 2 files (original `src/process_regions`, `src/dem_utils.py`, `src/inspect_dem.py`, `src/mask_sea.py`, `src/make_splits.py`, `configs/project_config.json`, `data/DATASET_METADATA.md`, `region1_utm.tif`, `region2_utm.tif`, `region2_masked.tif`, original `region2_blocks.json`, all 12 active Candidate A `.npy` files, and 4 PNGs in `results/`) were copied to `backups/phase2_candidate_a_20261126/`.
- Manifest: `backups/phase2_candidate_a_20261126/SHA256_MANIFEST.txt`
- Integrity verification: **27/27** files verified by SHA-256 after backup creation.

### 2.2 Stale & Obsolete `.npy` Quarantine (`backups/quarantine_stale_npy_20261126/`)
Instead of deleting stale files, **6** non-active `.npy` files were moved out of `data/processed/` into `backups/quarantine_stale_npy_20261126/` with `SHA256_MANIFEST.txt`:

| Quarantined File | Size (B) | Original Modified | SHA-256 | Reason |
|---|---:|---|---|---|
| `region2_b01_val.npy` | 1,960,128 | `2026-11-24 00:59:13` | `4E7A884D2E0C87983AF1C063D0D15282E74CC82C837837C1CE37CDA2ED7645D4` | Former Candidate A stale duplicate (`b01`) |
| `region2_b02_train.npy` | 1,960,128 | `2026-11-24 00:59:13` | `624D9395953C3EB4C5CF608888CB271B4515BA7248E12C34937162DF14445A83` | Former Candidate A stale duplicate (`b02`) |
| `region2_b07_train.npy` | 1,960,128 | `2026-11-24 00:59:13` | `2015EA12E5CC53517B94788B0CE8B5EDDC32B9DF3DF813A1E634EAD8B47A5FC4` | Former Candidate A stale duplicate (`b07`) |
| `region1_train.npy` | 191,288 | `2026-11-24 00:28:32` | `8B59CCB27A085BA830BAE288B3C9678D8C3634C09D577A0E56048E2129D98323` | Legacy unreferenced `region1` split (`(295, 162)`) |
| `region1_val.npy` | 128 | `2026-11-24 00:28:32` | `1858543BEB499A3C992D1769FBC8D2EBE7D479919E5BF5A24224CF76EA84C51B` | Legacy empty `region1` array (`(295, 0)`) |
| `region1_test.npy` | 74,468 | `2026-11-24 00:28:32` | `B5CD6F28D5B8C5E97B41967A28AAAA1130E38276675B2C66F68D04343BAF1DCE` | Legacy unreferenced `region1` split (`(295, 63)`) |

No files were permanently deleted.

---

## 3. Complete Change Log

| File | Action | Purpose & SHA-256 |
|---|---|---|
| `src/process_regions` -> `src/process_regions.py` | Renamed & refactored | Added `.py` extension, `main()` + `__main__` guard, `project_config.json` loading, input checks (`C890B025...`) |
| `src/dem_utils.py` | Refactored | Removed import-time execution, added `load_project_config()`, `utm_epsg()`, validation, `main()` + `__main__` guard (`D7571D2A...`) |
| `src/inspect_dem.py` | Refactored | Added `main()` + `__main__` guard, config loading, input validation, `plt.close()` (`415B2EA2...`) |
| `src/mask_sea.py` | Refactored | Added `main()` + `__main__` guard, config loading, input validation, `plt.close()` (`969FA6BD...`) |
| `src/make_splits.py` | Refactored & executed | Added `assign_joint_terrain_splits()` (Candidate D), stale `*.npy` cleanup before write, config loading, `__main__` guard (`6D835F47...`) |
| `configs/project_config.json` | Updated | Added `dem.nodata_value` and `splits` block (`block_size_px=700`, `gap_px=128`, `min_valid_fraction=0.95`, `split_version="candidate_d_v1"`) (`FA87294A...`) |
| `data/processed/region2_blocks.json` | Regenerated | Updated to Candidate D assignments with `split_version: "candidate_d_v1"` (`B89AF9C2...`) |
| `data/processed/region2_b{00..11}_{split}.npy` | Regenerated (12 files) | Candidate D `(700, 700)` `float32` block arrays; exact DEM slices (`F1D89FEB...`, `4E7A884D...`, etc.) |
| `results/region2_splits.png` | Regenerated | Updated spatial split map labeled `region2 block split (candidate_d_v1)` (`E68FDA39...`) |
| `data/DATASET_METADATA.md` & `README.md` | Updated | Documented Candidate D splits, `src/process_regions.py`, quarantine archive, and Phase 3/4 sync status |

---

## 4. Verification Results

- **Import Safety Test (Executed):** Importing `src.dem_utils`, `src.process_regions`, `src.mask_sea`, `src.make_splits`, and `src.inspect_dem` in a single Python process left SHA-256 hashes of `region1_utm.tif`, `region2_utm.tif`, `region2_masked.tif`, and `region2_blocks.json` **100% unchanged** (`True`).
- **Candidate D Execution (`python src/make_splits.py`):** Executed cleanly (`exit 0`), generating `12` usable blocks:
  - `train` (`6`): `region2_b00, b03, b04, b07, b08, b11` — roughness `2.96 / 5.57 / 9.19 m/px` (min/mean/max), mean elev `475.1 m`
  - `val` (`3`): `region2_b01, b06, b10` — roughness `3.30 / 5.40 / 8.12 m/px`, mean elev `488.6 m`
  - `test` (`3`): `region2_b02, b05, b09` — roughness `4.08 / 5.13 / 6.92 m/px`, mean elev `528.1 m`
- **Acceptance Validation Suite (Executed):**
  - `6/3/3` assignments match Candidate D exactly.
  - Exactly `12` `.npy` files exist in `data/processed/` (zero stale files).
  - All `12` `.npy` files have shape `(700, 700)` `float32`, `valid >= 99.71%` (`>= 95%`), and match `region2_masked.tif` pixel-for-pixel.
  - `0` overlapping blocks; minimum cross-split separation = `128.00` px (`3,840.0 m > 3,780 m` profile length).
  - All `3` E–W columns (`col=828, 1656, 2484`) are covered in `train` (`2,2,2`), `val` (`1,1,1`), and `test` (`1,1,1`).
- **Read-Only Downstream Loader Check (Executed):** `src.trajectories.load_blocks(s)` successfully loaded `6` train, `3` val, and `3` test `(700, 700)` arrays from the new `region2_blocks.json`.
- **Phase 3–8 Untouched Verification (Executed):** SHA-256 hashes of `src/trajectories.py`, `src/noise.py`, `src/baselines.py`, `region2_dataset.npz`, `region2_conditions.npz`, and `results/baseline_test.csv` are 100% identical to pre-Stage-B values.

---

## 5. Downstream Impact, Unresolved Issues, and Limitations

1. **Out-of-Sync Phase 3/4 Artifacts (Need Regeneration in Phases 3–4):**
   - `data/processed/region2_dataset.npz` (built by `src/trajectories.py` from `region2_blocks.json` + `.npy` files)
   - `data/processed/region2_conditions.npz` (built by `src/noise.py` from `region2_dataset.npz`)
   - `results/baseline_test.csv` (built by `src/baselines.py` from `region2_dataset.npz` + `region2_conditions.npz`)  
   All three still reflect the earlier Candidate A split (`2026-11-24`) and must be regenerated before CNN training or comparative evaluation.
2. **Separate Phase 3 Issue (Not Modified):** `src/trajectories.py` samples start positions in `[0, size - MARGIN)` without a lower `MARGIN`, causing North/West-pointing profiles near top/left edges to clip and skew heading counts. Recorded for Phase 3 investigation/fixing before regenerating `region2_dataset.npz`.
3. **Script Execution Scope:** `src/process_regions.py`, `src/mask_sea.py`, and `src/inspect_dem.py` were verified by safe import (`__main__` guard) and code inspection rather than re-running full GeoTIFF regeneration, preserving the original `region1_utm.tif`, `region2_utm.tif`, and `region2_masked.tif` untouched.

---

## 6. Rollback Instructions (Restore Candidate A)

To restore the exact pre-Stage-B Candidate A state from `backups/phase2_candidate_a_20261126/`:
1. Remove the 12 Candidate D `data/processed/region2_b*.npy` files and `data/processed/region2_blocks.json`.
2. Copy `backups/phase2_candidate_a_20261126/data/processed/region2_blocks.json` and `region2_b*.npy` back to `data/processed/`.
3. Copy `backups/phase2_candidate_a_20261126/results/region2_splits.png` back to `results/region2_splits.png`.
4. Copy `backups/phase2_candidate_a_20261126/configs/project_config.json` back to `configs/project_config.json`.
5. Restore original scripts from `backups/phase2_candidate_a_20261126/src/` (deleting `src/process_regions.py` if reverting the rename).
6. Verify hashes against `backups/phase2_candidate_a_20261126/SHA256_MANIFEST.txt`.

