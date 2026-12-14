# TerrainMatch: handoff

State of the project as of 14 Dec 2026, for whoever picks it up next (a person or an AI assistant).
Read this first, then `README.md`, `docs/METHODOLOGY.md` and `docs/RESULTS.md`.

## What it is

M.Tech CSE minor project: **Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation**.
An aircraft without GPS measures the ground height under it (radar altimeter minus barometric altitude). That 1-D terrain
profile is matched against a map to find where the aircraft is. A 1D CNN trained with contrastive learning (InfoNCE),
with an absolute-altitude input, is compared against classical matchers (MSE, demeaned MSE, NCC, demeaned MAD) and a
supervised CNN.

The deliverable is a research pipeline (`src/`), plus a web app (`server/` + `web/`) that runs the real trained models
live, for presenting to examiners.

## Run it

```powershell
.\run.ps1            # first run creates .venv and installs requirements; then starts the app
```

- Opens http://127.0.0.1:8765. Works offline. Trained checkpoints and processed data are included, so nothing needs training.
- Dev server directly: `.\.venv\Scripts\python.exe -m uvicorn server.main:app --port 8765` (serves the built `web/dist`).
- Front end: `cd web; npm install; npm run build` (the build output `web/dist` **is committed**, so commit it after UI changes).
  Type-check with `npx tsc -b`.
- The server warms up (loads data, models, embedding caches) in a background thread. `/api/status` says
  `starting | ready | error` and the device (CUDA if present, CPU otherwise).
- **Port clash:** port 8765 has also been used by an unrelated local app (`uvicorn backend.main:app`). If TerrainMatch
  will not start, check `Get-NetTCPConnection -LocalPort 8765`.

## Layout

| Path | What |
|---|---|
| `src/` | Pipeline: DEM processing (`process_regions`, `mask_sea`, `make_splits`), profiles (`trajectories`), noise (`noise`), baselines, CNN training/eval (`train`, `evaluate_cnn`, `cnn_utils`), reports/plots |
| `configs/project_config.json` | All parameters (resolution 30 m, 64 samples at 60 m, 8 headings, db stride 4 px = 120 m, block 700 px, tolerance 150 m, noise conditions and seeds) |
| `data/processed/` | `region2_dataset.npz` (queries + reference db per split), `region2_conditions.npz` (pre-degraded test/val queries), `region2_masked.tif` (DEM), block arrays, `region2_blocks.json` |
| `results/` | Result tables, per-query predictions, training logs, `embeddings/` cache (`<run>_<split>.npy` + `.stamp` = checkpoint mtime) |
| `server/engine.py` | Inference engine: data access, scoring for every method, `match()` (one fixed test query), `flight_room()` + `flight()` (custom flights) |
| `server/main.py` | FastAPI: `/api/status, /queries, /profile, /match, /room, /flight, /results, /training, /predictions, /embedding` + static SPA |
| `web/src/` | React + Vite + TS. `components/TerrainScene.tsx` (three.js terrain, pins, flight path, plane), `pages/*`, `lib/` (api, methods colours, simple names), `styles/global.css` + `styles/app.css` |
| `docs/` | Methodology, results, README media (`media/*.gif`, `screenshots/*.jpg`) |
| `brag-output/` | Git-ignored scratch: launch video work, screenshot/perf scripts (`work/look.mjs`, `work/shoot.mjs`, `work/perf*.mjs`) |
| `legacy/`, `backups/` | Older versions; not used by the app |

Site tabs (routes): Terrain `/`, Live demo `/demo`, How it works `/how`, Measurement `/measurement`, The model `/model`,
Results `/results`, Detailed results `/detailed`, The idea `/idea`.

## Data and numbers (verified; use only these)

- Region: Western Ghats / coastal Karnataka, Copernicus GLO-30 DEM, 30 m, 3254 x 3320 px (about 98 x 100 km).
- 12 blocks of 700 px (21 km), placed on an 828 px grid: 6 train, 3 val, 3 test (test: b02, b05, b09).
- Reference database: 295,704 profiles (every 120 m, 8 headings, starts at least 128 px (3.84 km) inside each block).
- Query = 64 samples, 60 m apart = 3.78 km ("3.8 km"). The model ends in flatten + MLP, so the **input length is fixed**.
- 3,000 test flights. Hit = within 150 m.
- Headline (combined condition: noise + gaps + bias + drift): **ours (`cnn_contrastive_alt`) 84.7 %** vs best classical
  75.2 %; top-5 95.5 %; median error 56 m; 1D CNN (supervised) 69.7 %; contrastive without altitude 77.7 %.
  Checkpoint 2.3 MB; about 16 ms per live query on the server (about 0.7 ms model time on a laptop CPU).

## Live demo internals (added Dec 2026)

- The user picks any start inside a test block, a heading (8-point compass) and a length of **3.8 to 21 km** (slider).
- `GET /api/room?row&col` gives the maximum length per heading. A 3.8 km piece is matchable if its start **or its end**
  lies in a block's db start region. Reading a piece backwards against the opposite heading lets a flight use almost
  the full 21 km block.
- `POST /api/flight`: extracts the profile from the DEM and applies the named condition with the same `degrade()`
  as the evaluation. Drift is scaled per km. The flight is cut into overlapping 64-sample pieces. Each piece is scored
  forwards and backwards (on **one shared z-scale**: separate scales broke matching). Each score votes for the implied
  flight start on the 120 m grid; votes are summed with a 3x3 tolerance, then refined to the best unblurred cell.
  A one-piece flight is plain top-1.
- Checked: clean single-piece flights give the same answer as `match()` on real test queries. Over 40 flights each
  (combined condition): 3.8 km gives classical 75 % / ours 88 % (matches the evaluation); 7.6 km and 15 km give
  100 % for both. **Longer flights make every method succeed**, so the model's advantage shows on short flights.
  There is no formal evaluation of long flights yet; do not quote long-flight accuracy as a result.
- A 21 km flight with 5 methods takes about 3-5 s.

## Design rules the project owner settled on (do not undo)

After many rejected redesigns (earthy texture, bold survey sheet, airy ridges, sky-to-sand split), the accepted
style is **"One sky"**: a minimal, editorial, canvas-first explorable explanation.

- Same pale baby-blue background (`--paper #f3f8fd`) on **every** page; white panels; thin `--rule` lines.
- IBM Plex Sans + Plex Mono; small headings (page title 34 px, section 18 px). No big hero text, no GSAP, no
  count-up numbers, no animated titles, no decorative backgrounds. "Not AI slop."
- Deep blue `#3a6b9f` marks **our model** in data. Earth tones only in data (map, classical method bars).
  Terracotta `#c4622d` = the measured / sensor line, also used for the flight path on the map.
- Controls are **quiet ink**: selected buttons white with a dark outline, step numbers plain grey, Fly button
  white with a dark outline. Rejected: dark-blue fills ("horrible"), baby-blue fills ("even more horrible"),
  white path, black/navy path.
- Method colours live in `web/src/lib/methods.ts`; tokens in `global.css`.
- **CSS gotcha:** `global.css` loads after `app.css`, so equal-specificity rules in `global.css` win. Edit
  `global.css` tokens directly or raise specificity (`html body …`). The latest overrides are at the end of `app.css`.
- Smoothness matters; animate in `useFrame`, not React state. An earlier 78 fps cap was the machine, not the site.

## Standing constraints

- **No names anywhere** (no student, guide or USN) in the site, README, commits or media.
- Only real, verified metrics (from `/api/results` and predictions). Never invent numbers.
- Only one cross-link in the site: Live demo → Results. No links scattered elsewhere.
- The branch `v3` on remote `fractal` is **public**. Push only with the owner's explicit OK.
- On remote `fractal`, **only `v3` is this project.** Its `main` and `v2` branches are a different, unrelated project:
  never push to, merge into, rebase onto, open PRs against or compare with them. TerrainMatch is kept on `v3` there on
  purpose, rather than in a repo of its own.
- Do not send personal information to outside services.

## Git state

- Working branch `v3`, last pushed `a2325a6` (fresh README GIF + screenshots, rebuilt dist). Working tree clean at handoff.
- Remotes: `fractal` (public repo; this project is **only** on branch `v3`, while `main` and `v2` there belong to another
  project and must not be touched), `origin` (older repo, `main`).
- Tags: `dashboard-full` (full research dashboard, pushed), `dashboard-classic`, `site-simple-8tabs` (= dd230b0, the
  8-tab site before the 2026-12 restyles; **local only**). Roll back a redesign with `git checkout <tag> -- web/src`.

## Open items / ideas

- **Hosting:** Vercel cannot run the backend (PyTorch about 4 GB installed, about 900 MB of data, several GB of RAM).
  Recommended: Hugging Face Spaces (free CPU, 16 GB RAM, Docker) with CPU-only torch and test-split data only.
  Not started; the owner must create the account themselves.
- `docs/media/explainer.gif` still shows an older design.
- `docs/screenshots/` still has unused old-dashboard images (`cases.png`, `findings.png`, `match*.png`, `profiles.png`,
  `results.png`, `model.png`). The README uses `home.jpg`, `how.jpg`, `results.jpg`, `model.jpg`.
- Optional: a proper evaluation of long flights (hit rate vs. length per method) if the report wants to claim it.
- Unused page files remain in `web/src/pages` (`Cases`, `Findings`, `Match`) from the full dashboard.
