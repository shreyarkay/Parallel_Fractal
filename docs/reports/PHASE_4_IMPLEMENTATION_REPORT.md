# PHASE 4 — IMPLEMENTATION REPORT: CONVENTIONAL BASELINE MATCHING

**Project:** Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation  
**Scope:** Phase 4 only (`src/baselines.py`, `tests/test_baselines.py`, `src/plot_baselines.py`, `results/baseline_val.csv`, `results/baseline_test.csv`, `results/figures/*.png`). Phases 1–3 remained untouched and Phase 5 CNN work was not started.

---

## 1. Original Codebase Audit

Pre-Phase-4 `src/baselines.py` (`SHA256: 3471A1C7...`) and `results/baseline_test.csv` (`SHA256: 8B52E018...`) had four blocking issues relative to Candidate D:
1. **Stale Candidate A Results:** `results/baseline_test.csv` was generated on `2026-11-25` using the old Candidate A `423,902`-profile DB rather than Candidate D's `295,704`-profile symmetric-margin DB.
2. **Incomplete & Unequal Query Counts:** Evaluated only `N_Q = 1000` queries (`N_MAD = 300` for `mad_demean`), preventing apples-to-apples comparison across algorithms and missing 2/3 of the test set.
3. **Missing Validation Benchmark & Chunked DB Loop:** Only evaluated `test` (no `baseline_val.csv`), skipped `sigma0` and `keep100`, and multiplied queries against the full DB in a single matrix rather than DB chunks.
4. **Hardcoded Parameters & Zero-Norm Safeguard:** Hardcoded `TOL = 150.0` without reading `configs/project_config.json`, and used `norm + EPS` rather than explicitly zeroing constant/near-constant rows in NCC.

---

## 2. Files Created and Modified

| File | Action | Purpose |
|---|---|---|
| `src/baselines.py` | Modified & executed | Reusable `prepare_db`, chunked `search`, `compute_metrics`, `evaluate_split`, `project_config.json` integration, CLI `--splits` + `__main__` guard |
| `tests/test_baselines.py` | Created & passed | Mathematical unit tests, zero-variance checks, dataset integrity, brute-force match, and full-DB chunk invariance |
| `src/plot_baselines.py` | Created & executed | Generates 5 research comparison and robustness plots from `baseline_val.csv` and `baseline_test.csv` |
| `results/baseline_val.csv` | Created | Candidate D validation benchmarks (`72` rows: `18` conditions × `4` algorithms, `3,000` queries each) |
| `results/baseline_test.csv` | Regenerated | Candidate D test benchmarks (`72` rows: `18` conditions × `4` algorithms, `3,000` queries each) |
| `results/figures/01..05*.png` | Created | 5 publication-grade comparison and robustness plots |
| `README.md` | Updated | Documented Phase 4 completion and updated artifacts |

---

## 3. Backup Location and SHA-256 Verification

Pre-Phase-4 baseline files were backed up to `backups/phase4_pre_candidate_d_20261126/` with `SHA256_MANIFEST.txt`:
- `src/baselines.py`: `3471A1C7BBDC255486637989826DBEA05F3D510B022CB2EF7B7DC05ACDB4D433` (`4,321` B)
- `results/baseline_test.csv`: `8B52E018233623145B3036048C7A43C6746477E92A999128070DAD7B93A88B1F` (`7,558` B)

---

## 4. Mathematical Definitions of Implemented Algorithms

For query $q \in \mathbb{R}^{64}$ and reference profile $r \in \mathbb{R}^{64}$ ($N = 64$), let $q' = q - \bar{q}$ and $r' = r - \bar{r}$:

1. **Raw MSE (`mse_raw`, minimize):**
   $$\mathrm{MSE}(q, r) = \frac{1}{N}\sum_{i=1}^{N}(q_i - r_i)^2$$
   Computed in `float64` via $(\|q\|_2^2 - 2 q^\top r + \|r\|_2^2)/N$ clamped at `>= 0.0` to retain absolute elevation sensitivity without float32 cancellation.
2. **Demeaned MSE (`mse_demean`, minimize):**
   $$\mathrm{MSE}_{\text{demean}}(q, r) = \frac{1}{N}\sum_{i=1}^{N}(q'_i - r'_i)^2$$
   Computed in `float64`, invariant to constant elevation offsets.
3. **Normalized Cross-Correlation (`ncc`, maximize):**
   $$\mathrm{NCC}(q, r) = \frac{\sum_{i=1}^{N} q'_i r'_i}{\|q'\|_2 \|r'\|_2}$$
   Mathematically equivalent to cosine similarity on demeaned profiles (`_safe_l2_normalize` in `float64`). If $\|q'\|_2 \le 10^{-8}$ or $\|r'\|_2 \le 10^{-8}$ (constant or near-constant profile), the normalized vector is set to $\mathbf{0}$, yielding $\mathrm{NCC} = 0.0$ with zero division-by-zero, `NaN`, or `Inf`.
4. **Demeaned MAD (`mad_demean`, minimize):**
   $$\mathrm{MAD}_{\text{demean}}(q, r) = \frac{1}{N}\sum_{i=1}^{N}|q'_i - r'_i|$$
   Explicitly **Mean Absolute Difference** (not Median Absolute Deviation), computed via chunked `torch.cdist(qc32, Dc32, p=1) / N`.

---

## 5. Matching and Ranking Methodology

- **Split Isolation:** Validation queries (`val_q_X` / `val_*`) match strictly against `val_db_X` (`295,704 × 64`); test queries (`test_q_X` / `test_*`) match strictly against `test_db_X` (`295,704 × 64`).
- **Precomputation (`prepare_db`):** Computes `D64`, `Dn64`, `Dc64`, `Dcn64`, `Dcu64`, and `Dc32` once per split (`0.210 s` val, `0.257 s` test; ~534 MB RAM).
- **Chunked Retrieval (`search`):** Processes `q_chunk = 250` queries against `db_chunk = 32,768` DB slices (`9` DB chunks per split), merging running Top-5 scores/indices cleanly (`_merge_topk`) without changing rankings.

---

## 6. Ground-Truth Correctness Definition

Queries are sampled at continuous off-grid positions inside `[128, 572)` while database entries sit on a `4`-pixel (`120 m`) discrete grid inside `[128, 572)`, so exact identical elevation vectors do not exist in the DB (nearest grid distance is up to `84.85 m`, theoretical median `~46 m`). Correctness is therefore defined by **Euclidean proximity in projected `30 m` UTM raster-metre coordinates**:
$$\mathrm{err}_m = \|\mathbf{xy}_{\text{db}}[\text{pred}] - \mathbf{xy}_{\text{q}}\|_2$$
- **Localization Tolerance:** `150.0 m` (from `configs/project_config.json`, coupled to the `120 m` DB stride).
- **Top-1 / Top-5 Accuracy:** Fraction of queries where rank-1 error $\le 150.0\text{ m}$ (or $\min_{j=1..5}\mathrm{err}_j \le 150.0\text{ m}$).
- **Distinction:** This measures geographic localization within `150 m`, distinct from exact profile-vector retrieval (`err = 0`) and `500 m` CNN classification cells (used in Phase 5). Heading mismatch is not penalized by the `150 m` position metric.

---

## 7. Dataset and Noise Conditions Evaluated

All **18** conditions in `data/processed/region2_conditions.npz` were evaluated per split (`3,000` queries each against `295,704` clean reference DB profiles; total `72` rows in `results/baseline_val.csv` and `72` rows in `results/baseline_test.csv`):
`clean`, `sigma0`, `sigma1`, `sigma2`, `sigma5`, `sigma10`, `sigma20`, `keep100`, `keep75`, `keep50`, `keep25`, `bias0`, `bias5`, `bias20`, `drift0`, `drift5`, `drift20`, `combined`.

---

## 8. Performance Results (Candidate D, N = 3,000 Queries)

### 8.1 Test Set Key Conditions (`results/baseline_test.csv`)

| Condition | `mse_raw` Top-1 / Top-5 / Med (m) | `mse_demean` Top-1 / Top-5 / Med (m) | `ncc` Top-1 / Top-5 / Med (m) | `mad_demean` Top-1 / Top-5 / Med (m) |
|---|---|---|---|---|
| `clean` | **0.9940** / 0.9990 / 47.9 | **0.9827** / 0.9950 / 47.8 | **0.9507** / 0.9827 / 48.0 | **0.9830** / 0.9953 / 47.8 |
| `sigma5` | **0.9880** / 0.9983 / 48.1 | 0.9623 / 0.9893 / 48.2 | 0.9157 / 0.9657 / 48.7 | 0.9527 / 0.9897 / 48.3 |
| `sigma10` | **0.9400** / 0.9900 / 49.5 | 0.8223 / 0.9353 / 52.3 | 0.7617 / 0.8680 / 54.6 | 0.7860 / 0.9090 / 54.2 |
| `sigma20` | **0.6640** / 0.8143 / 68.2 | 0.5013 / 0.6283 / 143.5 | 0.4327 / 0.5677 / 3864.9 | 0.4467 / 0.5793 / 3325.8 |
| `keep50` | **0.9613** / 0.9883 / 49.0 | 0.8847 / 0.9530 / 50.2 | 0.7770 / 0.8853 / 53.7 | 0.9053 / 0.9683 / 49.1 |
| `keep25` | **0.5940** / 0.7540 / 85.1 | 0.3520 / 0.5210 / 5477.2 | 0.2290 / 0.3717 / 14432.8 | 0.3877 / 0.5567 / 4684.5 |
| `bias0` (`σ=2`) | **0.9927** / 0.9983 / 47.9 | 0.9800 / 0.9953 / 47.9 | 0.9463 / 0.9810 / 48.0 | 0.9813 / 0.9953 / 47.9 |
| `bias5` (`σ=2`) | 0.9070 / 0.9460 / 50.4 | **0.9810** / 0.9950 / 47.9 | 0.9477 / 0.9823 / 48.1 | **0.9817** / 0.9937 / 47.9 |
| `bias20` (`σ=2`) | 0.4777 / 0.5453 / 606.0 | **0.9823** / 0.9947 / 47.9 | 0.9497 / 0.9817 / 48.1 | 0.9807 / 0.9947 / 47.9 |
| `drift5` (`σ=2`) | **0.9787** / 0.9947 / 48.5 | 0.9740 / 0.9933 / 48.0 | 0.9343 / 0.9753 / 48.2 | 0.9753 / 0.9930 / 48.0 |
| `drift20` (`σ=2`) | 0.6627 / 0.7343 / 65.7 | **0.7863** / 0.8510 / 54.4 | 0.7530 / 0.8170 / 54.9 | 0.7647 / 0.8357 / 56.5 |
| `combined` | 0.7500 / 0.8457 / 60.6 | **0.7517** / 0.8867 / 57.1 | 0.6413 / 0.7717 / 65.6 | 0.7430 / 0.8767 / 57.5 |

- **`sigma0` & `keep100`:** Identical to `clean` across all 4 algorithms.
- **Validation Set (`results/baseline_val.csv`) Clean Top-1:** `mse_raw = 0.9943`, `mse_demean = 0.9850`, `ncc = 0.9547`, `mad_demean = 0.9843` (`sigma20`: `0.7763 / 0.6067 / 0.5097 / 0.5543`; `bias20`: `0.5073 / 0.9807 / 0.9527 / 0.9830`; `combined`: `0.8113 / 0.8313 / 0.6923 / 0.8227`).

---

## 9. Runtime and Memory Observations (12-Thread CPU)

- **Database Preparation (Excluded from Query Matching Time):** `0.210 s` (`val`), `0.257 s` (`test`), ~534 MB RAM for `295,704 × 64` precomputed tensors.
- **Mean Query Matching Time (`val` / `test` across 18 conditions, `3,000` queries each):**
  - `ncc`: **2.089 s / 2.033 s** (`0.696 / 0.678 ms/query`) — fastest
  - `mse_demean`: **8.079 s / 8.018 s** (`2.693 / 2.673 ms/query`)
  - `mse_raw`: **8.100 s / 8.215 s** (`2.700 / 2.738 ms/query`)
  - `mad_demean`: **21.267 s / 21.607 s** (`7.089 / 7.202 ms/query`)
- **Total Evaluation Matching Time:** `711.62 s` (`val`) + `717.71 s` (`test`) = `~23.8 minutes` total.

---

## 10. Validation and Testing Results

All tests in `tests/test_baselines.py` **PASSED**:
1. **Mathematical & Zero-Variance Tests:** Verified exact match against explicit `(q - r)^2`, demeaned MSE, NCC (including exact equality with demeaned cosine similarity), and demeaned MAD; verified constant and `1e-10`-variance profiles yield `NCC = 0.0` with zero `NaN`/`Inf`.
2. **Dataset Integrity Tests:** Verified `(3000, 64)` queries, `(295704, 64)` DBs, `18` conditions per split, zero `NaN`/`Inf`, and zero in-place array mutation.
3. **Brute-Force & Chunk-Invariance Tests:** Verified `search(..., q_chunk=4, db_chunk=1100)` matches explicit NumPy brute force on `15` queries × `5,000` DB entries identically across all 4 methods, and verified `db_chunk=32768` matches `db_chunk=295704` identically across `20` `sigma5` queries on the full `295,704` test DB.

---

## 11. Generated Plots

All 5 research plots were saved in `results/figures/`:
- `results/figures/01_top1_accuracy_conditions.png`
- `results/figures/02_top5_accuracy_conditions.png`
- `results/figures/03_localization_error_conditions.png`
- `results/figures/04_clean_algorithm_comparison.png`
- `results/figures/05_robustness_curves.png`

---

## 12. Scientific Limitations and Interpretation

1. **Raw MSE vs. Elevation Bias:** `mse_raw` achieves the highest clean (`99.40%`), `sigma20` (`66.40%`), and `keep25` (`59.40%`) accuracy because absolute elevation strongly narrows candidate regions, but fails severely under barometric/calibration bias (`bias20`: `47.77%`, `med = 606.0 m`), where demeaned methods remain near `95%–98%`.
2. **NCC Flat-Terrain Vulnerability:** Removing both mean *and* scale makes `ncc` sensitive to flat-terrain shape ambiguity (`top1_flat = 90.99%` clean; `6.21%` at `sigma20` vs `87.99%` rugged), causing large outlier errors (`clean mean = 1305.3 m`).
3. **Degradation Ceiling Motivation for Phase 5:** All four conventional metrics degrade substantially under severe Gaussian noise (`sigma20`: `43%–66%`), heavy sparsity (`keep25`: `23%–59%`), drift (`drift20`: `66%–79%`), and combined degradation (`64%–75%`), establishing a clear, rigorous benchmark for Phase 5–6 CNN evaluation.
4. **Coordinate Tolerance:** The `150 m` tolerance checks spatial proximity only and does not penalize heading mismatch.

---

## 13. Implementation Issues Encountered

- **Shell Syntax Typo:** A standalone one-line summary snippet hit a PowerShell quote escaping error before being replaced cleanly by a heredoc script; all production scripts and tests ran with exit code `0`.
- **Precision Note:** `mad_demean` uses `float32` `torch.cdist` for tractable CPU runtime (~21 s per 3,000 queries), while `mse_raw`, `mse_demean`, and `ncc` run in `float64`.

---

## 14. Exact Commands to Reproduce

```powershell
.\.venv\Scripts\python.exe -m tests.test_baselines
.\.venv\Scripts\python.exe src\baselines.py --splits val test
.\.venv\Scripts\python.exe src\plot_baselines.py
```

---

## 15. Scope Confirmations

- **Phases 1–3 Unchanged (SHA-256 Verified):** `src/trajectories.py` (`F15D700B...`), `src/noise.py` (`EA88E7DF...`), `region2_dataset.npz` (`416FFDD6...`), `region2_conditions.npz` (`B4750700...`), `region2_blocks.json` (`B89AF9C2...`), and `src/make_splits.py` (`6D835F47...`) match pre-Phase-4 hashes identically.
- **Phase 5 Not Started:** Confirmed no CNN models, training scripts, or checkpoints (`src/cnn_utils.py`, `src/train.py`, `models/`) were created.

