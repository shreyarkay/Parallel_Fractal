# TerrainMatch — Dashboard Implementation Report

**Project:** Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation  
**Entry Point:** `app.py`  
**Launch Command:** `streamlit run app.py` (or `.\.venv\Scripts\python.exe -m streamlit run app.py`)  
**Scope:** Dashboard demonstration for Phases 1–4 only. All research scripts (`trajectories.py`, `noise.py`, `baselines.py`), datasets, splits, and Phase 4 CSVs remain completely unmodified; Phase 5 CNN work was not started.

---

## 1. Architecture

```text
tan_project/
|-- .streamlit/config.toml            # White & light-blue scientific theme
|-- app.py                            # Streamlit entry point, sidebar navigation, error guards
|-- dashboard/
|   |-- overview.py                   # Page 1: KPIs, pipeline status, DSM notes
|   |-- dataset_explorer.py           # Page 2: DEM heatmap, Candidate D blocks, split stats
|   |-- profile_explorer.py           # Page 3: 1D trajectories, 8-heading compass, comparison
|   |-- noise_analysis.py             # Page 4: 18 noise conditions overlay + metrics
|   |-- baseline_performance.py       # Page 5: Phase 4 val/test CSV analytics & plots
|   |-- matching_demo.py              # Page 6: Live Top-5 retrieval via src/baselines.py
|   |-- utils/
|       |-- data_loader.py            # @st.cache_data & @st.cache_resource loaders, UTM mapping
|       |-- metrics.py                # Profile/noise stats, matching wrapper, CSV observations
|       |-- visualizations.py         # Plotly figure builders
|       |-- formatters.py             # CSS cards, color palette, condition labels
|-- DASHBOARD_README.md
|-- DASHBOARD_IMPLEMENTATION_REPORT.md
```

---

## 2. Pages Implemented

1. **Page 1 — Overview (`dashboard/overview.py`):** Displays verified KPIs (`30 m` DEM, `12` blocks, `100,000` train profiles, `3,000` val/test queries, `295,704` val/test DBs, `18` conditions, `4` algorithms, `64` samples / `3,780 m`), 7-step pipeline status distinguishing completed Phases 1–4 from pending Phase 5 CNNs, and Copernicus GLO-30 DSM limitations.
2. **Page 2 — Terrain Dataset Explorer (`dashboard/dataset_explorer.py`):** Interactive downsampled DEM (`region2_masked.tif` / `region2_utm.tif`), `12` Candidate D `700 × 700` blocks overlaid in UTM Zone 43N, split boxplots, and per-block statistics.
3. **Page 3 — Elevation Profile Explorer (`dashboard/profile_explorer.py`):** Split/heading/index/sample-length controls, distance-vs-elevation plot, 8-heading polar compass aligned to raster geometry (`0°=E, 90°=S, 180°=W, 270°=N`), and two-profile raw/demeaned/difference comparison.
4. **Page 4 — Noise Analysis (`dashboard/noise_analysis.py`):** Interactive selection of all `18` precomputed conditions across `val`/`test`, synchronized clean vs degraded + residual plots, and RMSE/MAE/max-abs/retained-sample metrics.
5. **Page 5 — Conventional Baseline Performance (`dashboard/baseline_performance.py`):** Dynamic KPIs, sortable 4-algorithm table, data-driven observations (`derive_baseline_observations`), and 5 interactive Plotly charts directly reading `results/baseline_val.csv` and `results/baseline_test.csv`.
6. **Page 6 — Interactive Terrain Matching Demo (`dashboard/matching_demo.py`):** Live Top-5 retrieval against `295,704` clean DB profiles reusing `src.baselines.prepare_db` and `src.baselines.search`, displaying clean/degraded/Top-1/Top-5 profiles, Top-5 score/error table, and geographic UTM map of actual vs predicted locations.

---

## 3. Data Sources & Matching Integration

- **Read-Only Artifacts Consumed:** `configs/project_config.json`, `data/processed/region2_utm.tif`, `data/processed/region2_masked.tif`, `data/processed/region2_blocks.json`, `data/processed/region2_b*_*.npy`, `data/processed/region2_dataset.npz`, `data/processed/region2_conditions.npz`, `results/baseline_val.csv`, `results/baseline_test.csv`.
- **Direct Algorithm Reuse:** Page 6 calls `src.baselines.prepare_db(DB)` (cached via `@st.cache_resource` separately for `"val"` and `"test"`) and `src.baselines.search(query_profile[None, :], prep, method=algorithm, k=5)`. No baseline algorithm was reimplemented inside `dashboard/`.
- **Coordinate Mapping:** Raster-origin metre coordinates (`*_xy`) are converted to UTM Zone 43N `(Easting, Northing)` via the affine transform of `region2_masked.tif` (`raster_xy_to_utm`), preserving exact geographic alignment without inventing coordinates.

---

## 4. Performance Optimizations

- **Decimated DEM Loading:** `get_dem_overview_and_downsampled(..., stride=8)` reads `~415 × 407` pixels for Plotly rendering while computing full-raster min/max/mean/NoData via block windows once (`@st.cache_data`).
- **Cached Database Precomputation:** `get_prepared_database(split)` precomputes `D64`, `Dn64`, `Dc64`, `Dcn64`, `Dcu64`, and `Dc32` once per split (`@st.cache_resource`). Once cached, live single-query matching in Page 6 executes in **~0.10–0.12 s** across all 4 algorithms.
- **Zero In-Place Mutation:** Query and candidate arrays are copied when passed out of read-only NPZ caches.

---

## 5. Testing & Validation Results

1. **Dependencies:** Installed `streamlit==1.67.0` and `plotly==7.2.0` into `.venv/` and pinned them in `requirements.txt`.
2. **All 6 Pages (`streamlit.testing.v1.AppTest`):** Every page (`1. Overview` through `6. Interactive Matching Demo`) rendered with zero exceptions and zero deprecation warnings.
3. **Matching Demo Parity:** Verified `run_single_query_match("test", "sigma5", 42, algo, k=5)` matches `src.baselines.search` Top-5 indices and scores identically across `mse_raw`, `mse_demean`, `ncc`, and `mad_demean` (`0.101 s – 0.117 s` per query).
4. **Live Server HTTP Probe:** Started `python -m streamlit run app.py --server.port 8519 --server.headless true` and verified `GET /_stcore/health` (`200 ok`) and `GET /` (`200`).
5. **Artifact Integrity:** Confirmed via SHA-256 that Phase 2–4 scripts, Candidate D blocks, `region2_dataset.npz`, `region2_conditions.npz`, `baseline_val.csv`, and `baseline_test.csv` remain completely unmodified.

---

## 6. Limitations

- **Single-Query Latency on Cold Cache:** The first time a user runs Page 6 for a given split (`val` or `test`), `prepare_db()` takes ~0.25 s plus NPZ array read (~1–2 s), after which subsequent queries execute in ~0.11 s.
- **Position-Only Localization Metric:** Consistent with Phase 4, the `150 m` tolerance checks spatial proximity and does not penalize heading mismatch (both predicted and actual headings are displayed side-by-side on Page 6 for transparency).
- **Phase 5 Pending:** No CNN or Contrastive CNN models exist yet; Step 7 on Page 1 is explicitly labeled as pending.

---

## 7. Files Created and Modified

- **Created:** `.streamlit/config.toml`, `app.py`, `dashboard/__init__.py`, `dashboard/overview.py`, `dashboard/dataset_explorer.py`, `dashboard/profile_explorer.py`, `dashboard/noise_analysis.py`, `dashboard/baseline_performance.py`, `dashboard/matching_demo.py`, `dashboard/utils/__init__.py`, `dashboard/utils/data_loader.py`, `dashboard/utils/metrics.py`, `dashboard/utils/visualizations.py`, `dashboard/utils/formatters.py`, `DASHBOARD_README.md`, `DASHBOARD_IMPLEMENTATION_REPORT.md`.
- **Modified:** `requirements.txt` (added `streamlit==1.67.0` and `plotly==7.2.0`).
- **Unmodified:** All files in `src/`, `data/`, `configs/`, `results/`, `backups/`, and `tests/`.

