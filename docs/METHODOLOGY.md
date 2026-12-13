# Methodology

## Problem

A vehicle flies a straight 3.78 km leg and its radar altimeter, combined with barometric altitude, yields a ground
elevation profile of 64 samples at 60 m spacing. The task is to find where the leg started. The heading is assumed known
to one of eight directions 45° apart. A fix is **correct** when the matched start lies within **150 m** of the truth.

## Data

- **Terrain:** Copernicus DEM GLO-30, 74.60–75.50° E × 13.00–13.90° N (coastal Karnataka and the Western Ghats),
  reprojected to UTM 43N (EPSG:32643) at 30 m, giving 3254 × 3320 px. The sea is masked by connected components.
- **Splits:** twelve 700 × 700 px (21 km) blocks, 6 train / 3 validation / 3 test, chosen to balance terrain roughness
  and elevation across splits (Candidate D, `src/make_splits.py`). No test terrain is used in training or model selection.
- **Profiles:** bilinear samples of the DEM along a straight line (`src/trajectories.py`). Starts are drawn at least
  128 px from block edges so every heading stays inside its block.
- **Reference database:** for each validation and test block, a profile at every 4 px (120 m) grid point in all 8 headings.
  That is 111 × 111 × 8 = 98,568 profiles per block and 295,704 per split.
- **Queries:** 3,000 per split, with random off-grid starts and headings.
- **Measurement conditions** (`src/noise.py`): Gaussian noise σ ∈ {0, 1, 2, 5, 10, 20} m; samples kept ∈ {100, 75, 50, 25} %
  (missing samples linearly interpolated); constant altitude bias std ∈ {0, 5, 20} m; linear drift std ∈ {0, 5, 20} m
  (bias and drift also add σ 2 m noise); and *combined* (σ 5 m, 50 % kept, 5 m bias, 5 m drift). Validation and test
  use different random seeds.

## Methods

**Classic matchers** (`src/baselines.py`) do exhaustive search over the database:
- raw MSE
- demeaned MSE (invariant to constant bias)
- normalised cross-correlation (invariant to bias and scale)
- demeaned mean absolute difference

**Learned embeddings** (`src/cnn_utils.py`, `src/train.py`):

- **Encoder:** 1D CNN (603k parameters).
  - Stem conv k7 → three stride-2 residual stages (64→32→16→8 samples, 64→128 channels) → flatten → MLP → 64-D
    L2-normalised embedding.
  - Matching is a cosine-similarity search over the pre-embedded database.
- **Input features:**
  - *dual* (default, bias-invariant): the demeaned profile / 50 m, and the demeaned profile / (std + 1).
  - *tri* (the "+ altitude" variants): adds the profile mean altitude / 250 m as a third channel. The network learns from
    bias augmentation how far to trust absolute altitude.
- **Training data:** profiles are sampled on the fly on the GPU from the six training blocks, with the same bilinear
  sampler as the dataset (verified by unit test). Each step corrupts them with the noise model: σ ~ U[0, 25] m (p 0.9),
  bias (p 0.5), drift (p 0.5), sparsification keep ~ U[0.2, 1] (p 0.5).
- **Contrastive objective:** symmetric InfoNCE, τ = 0.1, batch 1,024.
  - Each pair is a clean "reference" view and a corrupted view of the same place, shifted by up to ±2 px (±60 m).
  - *Local batching:* batches are groups of 8 tracks within ±50 px of each other, so negatives are hard.
  - *False-negative mask:* pairs on the same heading less than 5 px apart are excluded from the negatives.
- **Supervised objective:** cosine-softmax (CosFace, s 30, m 0.1) classification over 500 m grid cell × heading classes
  of the training blocks. The classifier is discarded at test time and the same embedding search is used.
- **Optimisation:** AdamW (lr 2e-3, wd 1e-4), 500 warm-up steps then cosine decay, 15,000 steps. Every 1,000 steps the model
  is scored on the first 1,000 validation queries (clean, σ10, keep 25 %, combined). The checkpoint with the best mean is kept.
- **Re-ranking (hybrid):** the top 20 embedding candidates are re-scored with demeaned MSE.

## Evaluation

All methods use the same 3,000 test queries and the same database per condition (`src/evaluate_cnn.py`). Reported metrics:
- top-1 and top-5 accuracy within 150 m, median and 90th-percentile localisation error
- top-1 by roughness tertile (detrended relief std)
- CPU cost: batched ms per query, single-query latency, database preparation time, parameters, checkpoint size and index size

The **ambiguity margin** is the score gap between the best match and the best candidate more than 300 m away. It is used for
the risk–coverage curves (accuracy when only the most confident fraction of queries is answered).

Ablations change one factor of the contrastive model at a time:
- random rather than local batches
- no false-negative mask
- noise-only or no augmentation
- amplitude-only or shape-only input
- τ 0.05 / 0.2
- 32-D / 128-D embeddings
- supervised with 250 m cells

## Architecture of the software

- `server/engine.py` loads the dataset, conditions and checkpoints. It caches database embeddings per checkpoint
  (`results/embeddings/`) and answers live matches: every method's top-5 and a percentile-ranked similarity surface over
  the true block. `server/main.py` exposes this through FastAPI and serves the built frontend.
- `web/` is a React 19 + TypeScript app (Vite). It uses three.js / react-three-fiber for the terrain, D3 for charts, and
  shared design tokens (`web/src/styles`) and method colours (`web/src/lib/methods.ts`) across every view. All numbers come
  from the API; nothing is hard-coded.
- `src/build_assets.py` renders the terrain textures and heightmap the frontend uses.

## Limitations

- One region and one terrain model. Results on flatter or featureless terrain are untested.
- Straight tracks with heading known to the nearest 45°. Curved flight and heading error are not modelled.
- The search area is three 21 km blocks. Larger areas contain more look-alike terrain.
- Measurements are simulated from the same DEM as the database. Vegetation, buildings, radar footprint effects and
  DEM error are not represented.
- Each model is a single training run (one seed). Small differences between learned variants are within run-to-run variation.
