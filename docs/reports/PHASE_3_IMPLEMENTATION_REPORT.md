# PHASE 3 — IMPLEMENTATION REPORT (OPT1 SAMPLING, NOISE SEED INDEPENDENCE, AND CANDIDATE D REGENERATION)

**Project:** Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation  
**Scope:** Phase 3 only (`src/trajectories.py`, `src/noise.py`, `configs/project_config.json`, `region2_dataset.npz`, `region2_conditions.npz`, metadata docs). Phase 2 artifacts and Phase 4 (`src/baselines.py`, `results/baseline_test.csv`) were left strictly untouched.

---

## 1. Changes Made

| File | Action | Summary of Changes | New SHA-256 (first 16 hex) |
|---|---|---|---|
| `src/trajectories.py` | Modified & run | Implemented Opt1 `[MARGIN, size - MARGIN)` start bounds in `random_samples()` and `build_database()`; snapped `< 1e-12` trig residuals (`cos(3π/2)`, `sin(π)`) to `0.0`; integrated `configs/project_config.json`; added `main()` + validation (`6,559` B) | `F15D700B39911823` |
| `src/noise.py` | Modified & run | Configured independent `val`/`test` RNG seed offsets (`val=0`, `test=1000`) and collision-free `base_seeds` (`bias=310`); integrated `configs/project_config.json`; preserved `bias0`/`drift0` `sigma=2.0` semantics (`5,913` B) | `EA88E7DFBB68EFA5` |
| `configs/project_config.json` | Modified | Added `profile.sampling_mode`, `n_train_profiles`, `n_eval_queries`, `trajectory_seeds`, and full `noise` configuration (`1,570` B) | `45572F22A4F55A60` |
| `data/processed/region2_dataset.npz` | Regenerated | Rebuilt from Candidate D blocks with Opt1 sampling (`195,279,294` B) | `416FFDD6F12C7B05` |
| `data/processed/region2_conditions.npz` | Regenerated | Rebuilt with independent `val` and `test` RNG streams (`27,657,142` B) | `B4750700AEEEC5C5` |
| `data/DATASET_METADATA.md` & `README.md` | Updated | Updated NPZ sizes/shapes (`295,704` DB profiles), Opt1 sampling description, independent noise seeds, and Phase 4 sync warning | — |

---

## 2. Backup and SHA-256 Manifest Details

Before editing any file, original Phase 3 artifacts were copied to `backups/phase3_candidate_a_20261126/` and verified 6/6 against `backups/phase3_candidate_a_20261126/SHA256_MANIFEST.txt`:
- `configs/project_config.json`: `FA87294A7A67CEA6E806DE27126F67D99CC381375713DBB19541B3A41129F605` (`889` B)
- `data/DATASET_METADATA.md`: `61E996D1E0430D903CDC23E28C8715FD2CA66D566A35B64F35CFFA11AC732257` (`8,206` B)
- `data/processed/region2_conditions.npz`: `1A7089097E5F542BD45F181D812B3CEE2FFA4E367A6134AC378CDA26621F5687` (`27,657,142` B)
- `data/processed/region2_dataset.npz`: `B57444E7305DFFA44340753D5AE6921B0755C9B7FBFCBFC7D0449786B5A3F459` (`267,407,294` B)
- `src/noise.py`: `31520652B8D23B17383163EE3D1C494B21FE9B9DACE18E74E8E677A385E2F051` (`3,427` B)
- `src/trajectories.py`: `1A2EBE39A41DABA5327BCD3373A45D48E99BB7BB37E8B00152C619365C2C15DC` (`4,245` B)

*(Note: Original Candidate A Phase 2 files remain independently preserved in `backups/phase2_candidate_a_20261126/`.)*

---

## 3. Exact Trajectory Sampling Implementation (`Opt1`)

- **Symmetric Start Bounds:** Both `random_samples()` (`rng.uniform(MARGIN, size - MARGIN, per)`) and `build_database()` (`np.arange(MARGIN, size - MARGIN, STRIDE, dtype=float)`) sample start positions `(rs, cs)` strictly in `[128, 572)` within each `700 × 700` block (`111 × 111 = 12,321` DB grid points per block × `8` headings × `3` blocks = `295,704` profiles per split).
- **270° Cosine Precision Fix:** In `sample_profiles()`, `np.where(np.abs(np.sin(th)) < 1e-12, 0.0, np.sin(th))` and `np.where(np.abs(np.cos(th)) < 1e-12, 0.0, np.cos(th))` eliminate floating-point drift (`cos(1.5π) = -1.84e-16 -> 0.0`), verified by synthetic corner tests across all 8 headings and `col=0` at `270°`.
- **Preserved Geometry:** `64` samples, `60.0 m` spacing (`SP = 2.0 px`), `3,780 m` profile length, `8` headings (`45°` step), `120 m` DB stride (`4 px`), `order=1` bilinear interpolation, seeds `train=1, val=2, test=3`.

---

## 4. Before / After Heading Distribution

| Heading | Before `train` (%) | After `train` (`100k`) | Before `val_db` (%) | After `val_db` (`295,704`) | After `test_db` (`295,704`) |
|---|---:|---:|---:|---:|---:|
| `0 (0°)` | 14.15% | 12,348 (12.35%) | 14.43% | **36,963 (12.50%)** | **36,963 (12.50%)** |
| `1 (45°)` | 14.40% | 12,489 (12.49%) | 14.43% | **36,963 (12.50%)** | **36,963 (12.50%)** |
| `2 (90°)` | 14.50% | 12,546 (12.55%) | 14.43% | **36,963 (12.50%)** | **36,963 (12.50%)** |
| `3 (135°)` | 11.97% | 12,440 (12.44%) | 12.11% | **36,963 (12.50%)** | **36,963 (12.50%)** |
| `4 (180°)` | 11.05% | 12,396 (12.40%) | 11.20% | **36,963 (12.50%)** | **36,963 (12.50%)** |
| `5 (225°)` | 10.44% | 12,604 (12.60%) | 10.16% | **36,963 (12.50%)** | **36,963 (12.50%)** |
| `6 (270°)` | 11.29% | 12,541 (12.54%) | 11.12% | **36,963 (12.50%)** | **36,963 (12.50%)** |
| `7 (315°)` | 12.18% | 12,636 (12.64%) | 12.11% | **36,963 (12.50%)** | **36,963 (12.50%)** |

`val_q` (`3,000`) ranges `11.33%–13.90%` (`340–417`); `test_q` (`3,000`) ranges `11.87%–13.27%` (`356–398`).

---

## 5. Noise Seed Configuration (`configs/project_config.json`)

- **Split Offsets:** `val = 0`, `test = 1000`
- **Base Seeds:** `sigma = 100`, `keep = 200`, `bias = 310`, `drift = 400`, `combined = 500`
  *(Note: `bias` base seed was set to `310` rather than `300` after the seed-uniqueness assertion caught that `keep100` (`200 + 100 = 300`) collided numerically with `bias0` (`300 + 0 = 300`).)*
- **Condition Seeds:** `seed = split_offset + base_seed + param_val` (`val` seeds in `100–500`; `test` seeds in `1100–1500`; `34/34` non-clean keys strictly unique).
- **Preserved Semantics:** `bias0` and `drift0` retain `sigma=2.0 m` baseline Gaussian noise (`val_rmse = 1.998 / 1.995 m`, `test_rmse = 1.999 / 2.000 m`).

---

## 6. Dataset Regeneration Details

- **`region2_dataset.npz` (`195,279,294` B):**
  - `train_X` `(100000, 64)` `float32`, elev `[1.50, 1725.39] m`, std `p10/p50/p90 = [9.9, 30.3, 155.8]`
  - `val_q_X` `(3000, 64)` `float32`, elev `[2.02, 1345.11] m`, std `p10/p50/p90 = [12.1, 32.2, 83.0]`
  - `val_db_X` `(295704, 64)` `float32`, elev `[2.00, 1408.12] m`, std `p10/p50/p90 = [11.8, 32.3, 82.2]`
  - `test_q_X` `(3000, 64)` `float32`, elev `[1.96, 1640.32] m`, std `p10/p50/p90 = [10.2, 21.3, 84.9]`
  - `test_db_X` `(295704, 64)` `float32`, elev `[1.18, 1649.05] m`, std `p10/p50/p90 = [10.3, 21.4, 85.3]`
- **`region2_conditions.npz` (`27,657,142` B):** `36` `(3000, 64)` `float32` arrays (`18` `val_*`, `18` `test_*`).

---

## 7. Validation Results

- **Trajectory & Boundary Checks (PASS):**
  - `0` NaN values across all splits; `0` out-of-bounds rejections; `0` duplicate `(xy, head)` pairs; `0` exact duplicate elevation vectors in `train_X`, `val_q_X`, `test_q_X`.
  - All start coordinates verified strictly inside `[128.00, 572.00)` locally in every block.
  - Block coordinates verified exact match to Candidate D (`train`: `b00,b03,b04,b07,b08,b11`; `val`: `b01,b06,b10`; `test`: `b02,b05,b09`).
  - Minimum `val_q` vs `test_q` Euclidean distance = `11,551.1 m` (`>= 3,840 m` block separation; `0` cross-split leakage).
- **Noise Checks (PASS):**
  - `val_clean == val_q_X`, `test_clean == test_q_X`, `test_sigma0 == test_clean`, `test_keep100 == test_clean`.
  - Bit-exact reproducibility verified for `test_sigma5` and `test_bias20`.
  - Cross-split noise correlation (`val_diff` vs `test_diff`) across all 15 degraded conditions ranges from **`-0.02758` to `+0.02949`** (independent RNG streams verified; previously `+1.00000`).
- **Scope Untouched Verification (PASS):**
  - Verified identical SHA-256 hashes for `src/baselines.py` (`3471A1C7...`), `results/baseline_test.csv` (`8B52E018...`), `data/processed/region2_blocks.json` (`B89AF9C2...`), and `src/make_splits.py` (`6D835F47...`).

---

## 8. Remaining Limitations

1. **Phase 4 Baseline CSV Out of Sync:** `results/baseline_test.csv` still reflects the pre-Phase-3 Candidate A (`N_Q=1000`, `N_MAD=300`) run and must be regenerated in Phase 4.
2. **Interior Start Box Under Opt1:** Start positions `(rs, cs)` are restricted to `[128, 572)` (`13.32 km × 13.32 km`) per `21 km × 21 km` block so all 8 headings share identical spatial coverage (profile endpoints still visit the outer `128 px` border).
3. **`sparsify()` Loop Latency:** `src/noise.py`'s Python `for` loop is fast for `3,000` offline queries; Phase 5 CNN training should use a vectorized PyTorch/NumPy batch sparsification helper rather than calling `sparsify()` inside every training step.

---

## 9. Rollback Instructions

To restore the pre-Phase-3 Candidate A NPZ datasets and scripts from `backups/phase3_candidate_a_20261126/`:
1. Copy `backups/phase3_candidate_a_20261126/src/{trajectories.py,noise.py}` back to `src/`.
2. Copy `backups/phase3_candidate_a_20261126/configs/project_config.json` back to `configs/`.
3. Copy `backups/phase3_candidate_a_20261126/data/processed/{region2_dataset.npz,region2_conditions.npz}` back to `data/processed/`.
4. Copy `backups/phase3_candidate_a_20261126/data/DATASET_METADATA.md` back to `data/`.
5. Verify hashes against `backups/phase3_candidate_a_20261126/SHA256_MANIFEST.txt`.
*(Note: Rolling back `region2_dataset.npz` to Candidate A without also rolling back Phase 2 `region2_blocks.json` would reintroduce Candidate A/D mismatch.)*

