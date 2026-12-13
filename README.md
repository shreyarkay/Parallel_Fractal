# TerrainMatch — Deep-Learning Terrain Profile Matching for GPS-Denied Navigation

M.Tech (CSE) minor project.

An aircraft without GPS can still fix its position by measuring the ground beneath it with a radar altimeter and
matching that elevation profile against a terrain model. TerrainMatch compares four classic matchers (MSE, demeaned MSE,
NCC, demeaned MAD) with small 1D CNN embeddings trained by **supervised cell classification** and by **symmetric InfoNCE
contrastive learning**. It evaluates all of them on 3,000 held-out queries under 14 measurement conditions: noise,
sparse sampling, altitude bias, drift, and all of them combined. The results are presented in an interactive web application.

![Terrain](docs/screenshots/home.jpg)

| Live demo | Matching lab |
|---|---|
| ![Live demo](docs/screenshots/demo.jpg) | ![Matching lab](docs/screenshots/match.png) |
| **Results** | **Findings** |
| ![Results](docs/screenshots/results.png) | ![Findings](docs/screenshots/findings.png) |

## Headline results (test split, 3,000 queries, top-1 within 150 m)

| Condition | Best classic | Contrastive CNN | Contrastive CNN + altitude |
|---|---:|---:|---:|
| Clean | **99.4** (raw MSE) | 98.5 | 98.8 |
| Noise σ 10 m | **94.0** (raw MSE) | 78.3 | 85.6 |
| 25 % of samples kept | 59.4 (raw MSE) | 50.3 | **62.5** |
| Altitude bias 20 m | 98.2 (demeaned MSE) | 98.2 | 87.6 |
| Linear drift 20 m | 78.6 (demeaned MSE) | 86.9 | 89.0 |
| **Combined** (noise + sparse + bias + drift) | 75.2 (demeaned MSE) | 77.7 | **84.7** |

- **Learned embeddings help most when the measurement is badly corrupted.** Under combined degradation, the altitude-aware
  contrastive encoder is +9.6 points over the best classic matcher.
- **Raw elevation comparison is still best for clean or purely noisy profiles.**
- **A bias-invariant input buys robustness to altitude error.** The supervised CNN reaches 95.2 % under 20 m drift
  (best classic: 78.6 %).
- **CPU cost:** each encoder has 603k parameters (2.3 MB) and answers a query in about 0.7 ms batched, or 13–16 ms alone,
  against 2.6 ms for exhaustive raw-MSE search.

Full tables, ablations and costs are in [docs/RESULTS.md](docs/RESULTS.md).

## Alignment with the project synopsis

| Synopsis objective | Where it is delivered |
|---|---|
| DEM-based framework on Indian elevation data with simulated trajectories | `src/process_regions.py`, `src/trajectories.py`, `src/noise.py`: Copernicus GLO-30 over coastal Karnataka and the Western Ghats, 3,000 simulated flights per split, 18 measurement conditions |
| Lightweight 1D CNN for terrain-profile representations | `src/cnn_utils.py`: 603k parameters, 2.3 MB |
| Contrastive learning for robustness to noise, sparse observations and terrain ambiguity | `src/train.py`: symmetric InfoNCE with hard local negatives and a false-negative mask; robustness curves, terrain tertiles and ambiguity-margin analysis in the app |
| Compare correlation/MSE matching, a standalone 1D CNN and a contrastive 1D CNN on matching accuracy, localisation error and CPU inference time | `src/baselines.py`, `src/evaluate_cnn.py`, [docs/RESULTS.md](docs/RESULTS.md); the standalone CNN is the supervised cell-classification model |

Beyond the synopsis: altitude-aware encoders, hybrid embedding + MSE re-ranking, 11 ablations, risk–coverage analysis and
the interactive application with a live demonstration. One difference: the synopsis mentions "selected Indian regions";
the experiments use one main region (a second, small region is used only for debugging).

## Run it

Windows, from the repository root. The first run creates `.venv` and installs dependencies:

```powershell
.\run.ps1
```

Or with an existing Python 3.11+ environment:

```powershell
pip install -r requirements.txt
python run.py
```

The launcher regenerates anything missing, then serves the app at http://127.0.0.1:8765 and opens a browser.
It runs fully offline. The missing pieces it can rebuild are the 195 MB profile dataset (deterministic, about 1 min),
the terrain textures, and the frontend build. Rebuilding the frontend needs Node.js 20+; a prebuilt `web/dist` skips that step.

## The application

| Page | What it shows |
|---|---|
| **Terrain** | The study region in 3D (Copernicus GLO-30, 30 m) with the train/validation/test blocks. Click anywhere to extract a profile. |
| **Demo** | Live demonstration: an unseen test flight is picked at random, its measurement corrupted (choose clean, noise, sparse, bias, drift or everything), and every method searches the full database. Pins on the 3D terrain show each guess against the truth. Auto-tour flies a new flight every few seconds, and a scoreboard tallies the methods across the session. |
| **Profiles** | How a measurement is formed, with live sliders for noise, bias, drift and sparsity, plus how the reference database is laid out. |
| **Matching** | Any of the 3,000 test queries under any condition or custom noise, matched live by every method. Shows each method's similarity surface over the block, the top-5 candidates and the ambiguity margin. |
| **Model** | Encoder architecture, both training objectives, real training curves, a UMAP of the learned embedding space, and a model card with CPU cost. |
| **Results** | Method × condition matrix, robustness curves, terrain difficulty, accuracy vs CPU cost, risk–coverage curves and ablations. |
| **Cases** | Per-query error of any two methods side by side. Click a query to open it in the lab. |
| **Findings** | Conclusions, method and limitations. Every figure is computed from the result files. |

## Reproduce the experiments

```powershell
python src/trajectories.py                 # profile dataset (fixed seeds)
python src/noise.py                        # 18 measurement conditions per split
python src/baselines.py                    # classic matchers -> results/baseline_{val,test}.csv
python src/baseline_predictions.py         # per-query predictions for the app
python src/train.py --preset main          # supervised + contrastive (+ altitude variants), GPU recommended
python src/train.py --preset abl_random_batch abl_aug_none ...   # ablations (see PRESETS in src/train.py)
python src/evaluate_cnn.py --runs contrastive supervised contrastive_alt supervised_alt --device cpu --timing
python src/embedding_projection.py         # UMAP for the Model page
python src/report.py                       # docs/RESULTS.md from the CSVs
pytest                                     # 18 tests: baselines, CNN core, API
```

Each 15,000-step training run takes about 11 minutes on an RTX 4060 Laptop GPU. Checkpoints (2.4 MB each) are committed
in `results/runs/`, so the app works without retraining.

## Documentation

- [docs/METHODOLOGY.md](docs/METHODOLOGY.md): data, splits, models, training, evaluation protocol, architecture, limitations
- [docs/RESULTS.md](docs/RESULTS.md): all result tables, generated from `results/*.csv`
- [data/DATASET_METADATA.md](data/DATASET_METADATA.md): raster metadata and data lineage
- [docs/reports/](docs/reports): earlier phase reports (preprocessing, splits, trajectories, baselines)

## Repository layout

```text
configs/         project parameters (profile length, spacing, tolerance, splits)
data/raw/        Copernicus GLO-30 GeoTIFFs        data/processed/  UTM rasters, blocks, conditions
src/             pipeline: preprocessing, trajectories, noise, baselines, CNN training/evaluation, reports
server/          FastAPI backend (live matching engine)
web/             React + TypeScript + three.js + D3 frontend
results/         CSVs, per-query predictions, training runs and checkpoints
tests/           pytest suite
legacy/          the original Streamlit dashboard (superseded)
backups/         checksummed snapshots taken before earlier pipeline changes
```

Elevation data: Copernicus DEM GLO-30, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided
under COPERNICUS by the European Union and ESA.
