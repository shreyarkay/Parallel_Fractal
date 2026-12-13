# TerrainMatch — Interactive Research Dashboard

**Application:** TerrainMatch (*Terrain Intelligence & GPS-Denied Localization Research Platform*)  
**Research Project:** Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation

---

## Overview

TerrainMatch is a local Streamlit + Plotly dashboard built on the verified Phase 1–4 artifacts of the M.Tech terrain-matching project. It demonstrates:
1. **Overview:** Verified dataset scope, 7-stage research pipeline status, and Copernicus GLO-30 DSM metadata.
2. **Terrain Dataset Explorer:** Interactive downsampled DEM heatmaps (`region2_masked.tif` and `region2_utm.tif`), the 12 Candidate D `700 × 700` geographic blocks, and split-level terrain comparisons.
3. **Elevation Profile Explorer:** 64-sample (`3,780 m`) 1D elevation trajectories across Train/Val/Test, 8-heading compass indicator (`0°–315°`), and two-profile raw/demeaned/difference comparisons.
4. **Noise Analysis:** Interactive inspection of all 18 pre-generated conditions in `region2_conditions.npz` (clean, Gaussian noise, sparsification, bias, drift, combined) with residual overlays and RMSE/MAE/max-deviation metrics.
5. **Conventional Baseline Performance:** Dynamic KPI cards, sortable comparison table, automated observations, and 5 interactive Phase 4 charts backed directly by `results/baseline_val.csv` and `results/baseline_test.csv`.
6. **Interactive Terrain Matching Demo:** Live Top-5 retrieval against the 295,704-profile reference database using `src/baselines.py` directly, plotting retrieved profiles and UTM coordinates.

---

## Setup & Launch (Windows 11 PowerShell)

1. Activate the project virtual environment from the repository root (`tan_project/`):

```powershell
.\.venv\Scripts\Activate.ps1
```

If PowerShell blocks script execution, use a terminal-scoped bypass:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

2. Ensure dependencies are installed (`streamlit==1.67.0` and `plotly==7.2.0` are included in `requirements.txt`):

```powershell
pip install -r requirements.txt
```

3. Launch the dashboard:

```powershell
streamlit run app.py
```

Or run directly via the virtual environment executable without activating:

```powershell
.\.venv\Scripts\python.exe -m streamlit run app.py
```

Then open the local URL displayed in the terminal (default `http://localhost:8501`).

---

## Required Project Artifacts

The dashboard reads (strictly read-only) from:
- `configs/project_config.json`
- `data/processed/region2_utm.tif` and `data/processed/region2_masked.tif`
- `data/processed/region2_blocks.json` and active `region2_b*.npy` files
- `data/processed/region2_dataset.npz` and `data/processed/region2_conditions.npz`
- `results/baseline_val.csv` and `results/baseline_test.csv`

No source datasets, DEMs, or CSV results are modified by running TerrainMatch.

