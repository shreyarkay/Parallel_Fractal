<div align="center">

# TerrainMatch

**Finding an aircraft without GPS, using only the shape of the ground below it.**

M.Tech (CSE) minor project · Deep-learning terrain profile matching for GPS-denied navigation

<img src="docs/media/explainer.gif" width="820" alt="An aircraft scans the terrain with a radar altimeter; the profile is matched against the map">

</div>

<br>

## The idea

GPS can be jammed. The ground can't. Every strip of land has its own pattern of hills and valleys, like a fingerprint.

1. **Sense.** A radar altimeter on the aircraft measures the ground height every 60 m. That gives 64 readings, a 3.8 km profile.
2. **Encode.** A small neural network (a 1D CNN) turns the profile into a short fingerprint of 64 numbers.
3. **Search.** That fingerprint is compared against **295,704** fingerprints pre-computed from a satellite terrain map.
4. **Locate.** The closest match is where the aircraft is.

Real sensors are messy: readings are noisy, some go missing, and the altitude can be off by a fixed amount or slowly drift.
The network was trained to ignore exactly that, by learning that a clean profile and a deliberately corrupted copy of it
come from the same place.

## Does it work?

Tested on **3,000 flights the models never saw**. A flight counts as found when the guess lands within 150 m of the truth.

| Measurement | Best classical method | TerrainMatch |
|---|:---:|:---:|
| Clean | **99.4 %** | 98.8 % |
| Only 25 % of readings kept | 59.4 % | **62.5 %** |
| Noise + gaps + bias + drift, all at once | 75.2 % | **84.7 %** |

With a clean sensor, simply comparing heights point by point is hard to beat. When the measurement gets messy, the learned
fingerprint pulls ahead. The model is 2.3 MB and answers in about **0.7 ms per query on an ordinary laptop CPU**, no GPU needed.

<div align="center">
<img src="docs/media/demo.gif" width="820" alt="Live demo: pick a start, a direction and a distance; the aircraft flies it and each method guesses where it started">
<br><sub>The live demo: a 12 km flight west with every sensor problem at once. The reading is cut into 3.8 km pieces that must agree on one spot.</sub>
</div>

## Try it

On Windows, with Python 3.11 or newer installed:

```powershell
.\run.ps1
```

The first run sets everything up (about 5–10 minutes). After that it opens in your browser at http://127.0.0.1:8765
and works completely offline. The trained models are included, so there's nothing to train.

## Inside the app

| Tab | What you see |
|---|---|
| **Terrain** | The study area in 3D: the Western Ghats and coastal Karnataka, from Copernicus 30 m satellite data |
| **Live demo** | Pick a start, a direction (8 compass points) and a distance (3.8 to 21 km) and a sensor problem, watch the aircraft fly it, and see where every method thinks it started |
| **How it works** | The four steps, with live sliders that damage a real measurement |
| **Measurement** | From terrain to a measurement: place a track on any block and see the profile and its error |
| **The model** | The network, its training curves, the embedding space and the model card |
| **Results** | Every method on 3,000 unseen test flights: by sensor problem, as the sensor gets worse, flat versus hilly ground, how close the guesses are, and what it takes to run |
| **Detailed results** | All 10 methods under 14 conditions as a heatmap, test and validation splits, robustness to each disturbance |
| **The idea** | Why this problem, and what is new, each idea with its measured gain |

The full research dashboard (detailed matching lab, model internals, every method and variant) is kept at the git tag `dashboard-full`.

![The 3D terrain view](docs/screenshots/home.jpg)

| How it works | Results | The model |
|---|---|---|
| ![How it works](docs/screenshots/how.jpg) | ![Results](docs/screenshots/results.jpg) | ![The model](docs/screenshots/model.jpg) |

<details>
<summary><b>For the technically curious</b></summary>

<br>

- **Methods compared:** four classical matchers (raw MSE, demeaned MSE, normalised cross-correlation, demeaned MAD) and
  1D CNN encoders trained two ways: supervised cell classification, and contrastive learning (symmetric InfoNCE), each
  with and without an absolute-altitude input.
- **Data:** Copernicus GLO-30 over 74.6–75.5° E, 13.0–13.9° N, split into separate training, validation and test blocks
  so test terrain is never seen in training. 14 measurement conditions are evaluated.
- **Stack:** PyTorch · FastAPI · React · three.js · D3.
- **Full details:** [methodology](docs/METHODOLOGY.md) · [all results and ablations](docs/RESULTS.md) ·
  [dataset notes](data/DATASET_METADATA.md)

**Reproduce everything** (training takes about 11 minutes per model on a laptop GPU):

```powershell
python src/trajectories.py; python src/noise.py; python src/baselines.py; python src/baseline_predictions.py
python src/train.py --preset main
python src/evaluate_cnn.py --runs contrastive supervised contrastive_alt supervised_alt --device cpu --timing
python src/embedding_projection.py; python src/report.py; pytest
```

**Synopsis objectives and where they are delivered**

| Objective | Delivered in |
|---|---|
| DEM-based framework on Indian elevation data with simulated trajectories | `src/process_regions.py`, `src/trajectories.py`, `src/noise.py` |
| Lightweight 1D CNN for terrain profiles | `src/cnn_utils.py` (603k parameters, 2.3 MB) |
| Contrastive learning for robustness to noise, sparsity and ambiguity | `src/train.py` |
| Compare MSE/correlation, a standalone CNN and a contrastive CNN on accuracy, error and CPU time | `src/baselines.py`, `src/evaluate_cnn.py`, [docs/RESULTS.md](docs/RESULTS.md) |

</details>

<br>

<sub>Elevation data: Copernicus DEM GLO-30, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided
under COPERNICUS by the European Union and ESA.</sub>
