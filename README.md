# Parallel Fractal Generation & Dynamic Load Balancing

A High Performance Computing project that renders the **Mandelbrot set** in parallel and
compares **static** against **dynamic load balancing** strategies — with images that show
*which thread computed which pixel*, timelines of every thread, and speedup graphs.

* **C++17 + OpenMP** — 6 scheduling strategies on all CPU cores (shared memory)
* **MPI** *(optional)* — the same problem with separate processes and a master–worker scheme
* **Python** — one command builds, runs, benchmarks and produces an HTML report
* Runs on an **ordinary laptop** — no GPU, no cluster, no admin rights needed

<p align="center"><img src="docs/images/animation.gif" alt="static vs dynamic rendering" width="900"></p>

<p align="center"><i>Real per-row timings replayed: with static scheduling (left) the threads in
the middle are still working long after the others have finished. With dynamic scheduling (right)
all 16 threads finish together.</i></p>

---

## Contents

1. [Quick start](#1-quick-start)
2. [What you get](#2-what-you-get)
3. [Results](#3-results)
4. [How it works](#4-how-it-works)
5. [Project structure](#5-project-structure)
6. [Commands and options](#6-commands-and-options)
7. [MPI (optional)](#7-mpi-optional)
8. [Troubleshooting](#8-troubleshooting)
9. [Glossary](#9-glossary)

---

## 1. Quick start

### Windows (recommended path)

Requirements: **Windows 10/11** and **Python 3.9+**
([python.org](https://www.python.org/downloads/) — tick *"Add python.exe to PATH"*, or
`winget install -e --id Python.Python.3.12`).

```powershell
git clone https://github.com/shreyarkay/Parallel_Fractal.git
cd Parallel_Fractal
.\setup.bat
.\run.bat
```

That's all. `setup.bat` (one time, ~5 minutes):

| Step | What it does | Where |
|---|---|---|
| 1 | creates a Python **virtual environment** and installs `numpy`, `matplotlib`, `pillow` | `.venv\` |
| 2 | finds a C++ compiler with OpenMP. If none is installed it downloads a **portable GCC** (WinLibs MinGW-w64, ~264 MB) | `.tools\` |
| 3 | offers to install Microsoft MPI (optional — say *no* if unsure) | system |
| 4 | compiles the programs | `build\` |

Everything except the optional MPI stays **inside the project folder** — delete the folder and
it's gone. Nothing needs admin rights.

`run.bat` then builds, renders the images, runs the benchmark (~1–2 minutes) and opens
**`results\report.html`** in your browser.

> Tip: on a slow laptop start with `.\run.bat --preset quick` (a few seconds).

### Linux / WSL / macOS

```bash
git clone https://github.com/shreyarkay/Parallel_Fractal.git
cd Parallel_Fractal
sudo apt install -y g++ python3-venv      # Ubuntu/WSL   (macOS: brew install gcc)
./setup.sh
./run.sh
```

### Google Colab (no installation at all)

```python
!git clone https://github.com/shreyarkay/Parallel_Fractal.git
%cd Parallel_Fractal
!pip install -q -r requirements.txt
!python tools/hpc.py all --preset quick --no-open
from IPython.display import Image; Image("results/plots/timeline.png")
```

(Colab only has 2 CPU cores, so the speedups are small — use it to try the project, not for the
final measurements.)

---

## 2. What you get

After `run.bat` the `results/` folder contains:

| File | What it shows |
|---|---|
| `report.html` | **everything below on one page** — open this for the demo |
| `images/gallery_*_fractal.png` | four fractal renders (full set + three zoomed regions) |
| `images/<strategy>_owner.png` | the fractal tinted by **the thread that computed each row** |
| `images/<strategy>_work.png` | iterations per pixel — where the expensive work is |
| `plots/animation.gif` | static vs dynamic rendering replayed in real time |
| `plots/timeline.png` | per-thread timeline (busy / idle) |
| `plots/per_thread.png` | busy time of each thread |
| `plots/speedup.png`, `efficiency.png`, `imbalance.png` | scaling from 1 to N threads |
| `plots/chunk.png` | effect of the chunk size on dynamic scheduling |
| `summary.csv`, `bench.json` | all raw numbers (open the CSV in Excel) |

### Generated fractals

| Full set | Seahorse valley |
|---|---|
| ![](docs/images/fractal_full.png) | ![](docs/images/fractal_seahorse.png) |
| **Elephant valley** | **Spiral** |
| ![](docs/images/fractal_elephant.png) | ![](docs/images/fractal_spiral.png) |

### Which thread computed which pixel (16 threads)

Each colour is one thread. Darker regions cost more work.

| Static — one block per thread | Dynamic — idle threads grab the next 4 rows |
|---|---|
| ![](docs/images/owner_static.png) | ![](docs/images/owner_dynamic.png) |
| **Work map** — iterations per pixel (white = expensive) | **Work stealing** — idle threads steal from busy ones |
| ![](docs/images/work_map.png) | ![](docs/images/owner_steal.png) |

Zoomed in at full resolution — **static** (thick bands), **cyclic** (1-row stripes),
**dynamic** (chunks of 4 rows, irregular order):

![](docs/images/owner_zoom.png)

The work map explains everything: the black inside of the set costs the full 1500 iterations
per pixel while the outside escapes after a handful. With static scheduling the threads whose
band crosses the middle get almost all of that work.

---

## 3. Results

Measured on an **AMD Ryzen 7 7435HS** laptop (8 cores / 16 threads), Windows 11,
1920×1080 pixels, 1500 max iterations, median of 3 runs. Serial time: **1.214 s**.

| Strategy (16 threads) | Time (s) | Speedup | Efficiency | Imbalance |
|---|---:|---:|---:|---:|
| serial (1 thread) | 1.214 | 1.00× | 100% | — |
| static | 0.186 | 6.53× | 41% | **2.30** |
| cyclic | 0.117 | 10.38× | 65% | 1.26 |
| guided | 0.109 | 11.14× | 70% | 1.25 |
| steal (work stealing) | 0.092 | 13.20× | 83% | 1.05 |
| **dynamic** | **0.087** | **13.95×** | **87%** | **1.00** |
| queue (hand-written) | 0.087 | 13.95× | 87% | 1.01 |

*Imbalance = time of the busiest thread ÷ average thread time (1.00 = perfect).*
Your numbers will differ on other hardware — the **pattern** is what matters.

### Thread timeline

Coloured = computing, white = idle. The vertical line is when the whole image was finished.

![](docs/images/timeline.png)

### Work per thread

![](docs/images/per_thread.png)

### Scaling

| | |
|---|---|
| ![](docs/images/speedup.png) | ![](docs/images/imbalance.png) |

### Chunk size

![](docs/images/chunk.png)

### What the results show

1. **Static scheduling wastes more than half the machine.** At 16 threads the busiest thread
   works 2.3× longer than the average, so most threads sit idle — speedup only 6.5× on 16 threads.
   Adding threads barely helps (4 threads: 2.2×) because the middle bands stay expensive.
2. **Dynamic scheduling fixes it automatically.** Threads that get cheap rows simply come back
   for more. Imbalance drops to 1.00 and speedup rises to **14×**.
3. **Our hand-written work queue matches OpenMP's `dynamic`** — that is exactly what OpenMP
   does internally (a shared counter that threads increment atomically).
4. **Work stealing** is almost as good (13.2×) and needs no shared counter — each thread works
   on its own range and only touches others when it runs out. This scales better on very large
   machines where one shared counter becomes a bottleneck.
5. **Cyclic** (round-robin rows) is a cheap trick that works well here because neighbouring
   rows cost about the same — but it is still static, so it cannot react to slow cores.
6. **Guided** starts with large chunks; the first large chunks happen to be expensive, so it
   ends up less balanced (1.25) than plain dynamic.
7. **Chunk size is a trade-off.** 1–8 rows per chunk is ideal. 64+ rows per chunk leaves too few
   chunks to share out (1080 rows ÷ 128 = 9 chunks for 16 threads!) and imbalance returns.
8. **Speedup above 8 threads comes from SMT (hyper-threading)** — the CPU has 8 physical cores,
   each running 2 threads. That's why speedup is 14× rather than 16×.

> **On Intel hybrid laptops** (e.g. i5-13420H: 4 performance + 4 efficiency cores) the effect is
> even more interesting: E-cores are slower, so static scheduling is unbalanced *even for equal
> work*, while dynamic scheduling automatically gives the fast cores more rows.

---

## 4. How it works

### 4.1 The Mandelbrot set

Every pixel is a complex number `c`. Starting with `z = 0` we repeat `z = z² + c`:

* if `|z|` grows beyond 2 the point **escapes** → it is outside the set, coloured by how fast it escaped
* if it hasn't escaped after `max_iter` iterations it is considered **inside** → black

```cpp
while (n < max_iter && zr*zr + zi*zi <= 256.0) {   // src/common.hpp: compute_row()
    zi = 2*zr*zi + ci;
    zr = zr2 - zi2 + cr;
    zr2 = zr*zr;  zi2 = zi*zi;
    ++n;
}
```

Every pixel is independent ("embarrassingly parallel"), but **the cost per pixel varies from
1 to 1500 iterations** and you only know it after computing it. That unpredictable cost is why
load balancing matters.

The unit of work is **one image row**. A deliberate choice: we do **not** use the well-known
"skip the main cardioid" shortcut — it would hide the imbalance we want to study.

### 4.2 The strategies (`src/fractal_omp.cpp`)

| Strategy | Type | How it works |
|---|---|---|
| `serial` | — | one thread, the baseline |
| `static` | static | `schedule(static)`: rows split into equal contiguous blocks, one per thread |
| `cyclic` | static | `schedule(static,1)`: row *i* goes to thread *i mod T* |
| `dynamic` | **dynamic** | `schedule(dynamic,4)`: a free thread takes the next 4 rows |
| `guided` | **dynamic** | `schedule(guided)`: big chunks first, smaller later |
| `queue` | **dynamic** | hand-written: shared `std::atomic<int>` counter, `fetch_add(chunk)` |
| `steal` | **dynamic** | hand-written work stealing: each thread owns a block; when empty it steals **half** of the remaining rows of another thread |

The OpenMP versions share one loop; only the schedule changes:

```cpp
omp_set_schedule(kind, chunk);                 // static / dynamic / guided
#pragma omp parallel for schedule(runtime)
for (int y = 0; y < H; ++y) do_row(y, omp_get_thread_num());
```

Hand-written work queue — what `dynamic` does internally:

```cpp
std::atomic<int> next{0};
#pragma omp parallel
for (;;) {
    int start = next.fetch_add(chunk);         // grab the next chunk
    if (start >= H) break;
    for (int y = start; y < min(start + chunk, H); ++y) do_row(y, tid);
}
```

Work stealing — each thread has a range `[lo, hi)` protected by its own mutex. The owner takes
chunks from the front; a thread that runs out picks a victim and takes the **back half** of its
range. Threads only interact when someone runs out of work.

### 4.3 What is measured

For every row the program records `(thread, start time, end time, iterations)`. From that:

| Metric | Formula | Meaning |
|---|---|---|
| speedup | serial time ÷ parallel time | how much faster |
| efficiency | speedup ÷ threads | how well the threads are used (100% = ideal) |
| **imbalance** | busiest thread time ÷ average thread time | 1.00 = perfectly balanced |
| utilization | average busy time ÷ wall time | fraction of time threads were not idle |

Each configuration runs once untimed (warm-up, lets the CPU clock ramp up) and then 3 times;
the median is reported. On Windows the program opts out of *power throttling* (EcoQoS), which
otherwise slows background console programs to ~65% speed and makes timings unreliable.

### 4.4 Pipeline

```
setup.bat ──> .venv (Python packages) + .tools (portable GCC) + build/fractal_omp.exe

run.bat ──> tools/hpc.py all
              ├─ build    compile src/*.cpp            (g++ -O2 -fopenmp)
              ├─ render   fractal_omp --image --log    -> results/images/*.png, results/logs/*.csv
              ├─ bench    fractal_omp × ~40 configs    -> results/bench.json, summary.csv
              └─ report   tools/report.py (matplotlib) -> results/plots/*, results/report.html
```

The C++ program prints one JSON line per run (time, per-thread busy time, imbalance …) and can
write PNG images and a per-row CSV log; the Python side only orchestrates and plots.

---

## 5. Project structure

```
Parallel_Fractal/
├── setup.bat / setup.ps1   Windows one-time setup (venv + compiler + build)
├── run.bat   / run.ps1     Windows: run everything
├── setup.sh  / run.sh      Linux / WSL / macOS equivalents
├── requirements.txt        Python packages (numpy, matplotlib, pillow)
├── src/
│   ├── common.hpp          Mandelbrot kernel, options, timing records, PNG writer, colours
│   ├── fractal_omp.cpp     OpenMP program: 7 strategies
│   └── fractal_mpi.cpp     MPI program: static, cyclic, master-worker
├── tools/
│   ├── hpc.py              single entry point: check / build / render / bench / report / all
│   └── report.py           graphs, animation and report.html
├── docs/images/            images used in this README
├── build/                  compiled programs          (created, not in git)
├── results/                images, plots, report      (created, not in git)
├── .venv/                  Python virtual environment (created, not in git)
└── .tools/                 portable compiler          (created, not in git)
```

---

## 6. Commands and options

```powershell
.\run.bat                       # everything (= run.bat all)
.\run.bat --preset quick        # 960x540, fast check
.\run.bat --preset large        # 3840x2160, 3000 iterations (more work, clearer results)
.\run.bat render                # only the images
.\run.bat bench                 # only the timings
.\run.bat report                # rebuild graphs/report from existing results
.\run.bat check                 # show detected CPU, compiler, MPI
.\run.bat --threads 8           # limit the maximum thread count
.\run.bat docs                  # copy current results into docs/images (README pictures)
.\run.bat clean                 # delete build/ and results/
```

(Linux/macOS: `./run.sh` with the same arguments.)

The C++ program can also be used directly:

```powershell
build\fractal_omp.exe --strategy dynamic --threads 8 --chunk 4 --region seahorse --image out
build\fractal_omp.exe --help
```

| Option | Default | |
|---|---|---|
| `--strategy` | `dynamic` | `serial static cyclic dynamic guided queue steal` |
| `--threads` | all | number of threads |
| `--chunk` | 4 (dynamic) | rows per work unit |
| `--width --height` | 1920 1080 | image size |
| `--region` | `full` | `full seahorse elephant spiral` |
| `--max-iter` | per region | iteration limit |
| `--repeat`, `--warmup` | 1, 0 | timed / untimed runs |
| `--image PREFIX` | — | writes `PREFIX_fractal.png`, `PREFIX_owner.png`, `PREFIX_work.png` |
| `--log FILE.csv` | — | per-row timeline |

| Preset | Size | Iterations | Runtime of `run.bat` (8-core laptop) |
|---|---|---|---|
| `quick` | 960×540 | 800 | ~10 s |
| `standard` | 1920×1080 | 1500 | ~1.5 min |
| `large` | 3840×2160 | 3000 | ~10 min |

---

## 7. MPI (optional)

`src/fractal_mpi.cpp` solves the same problem with **separate processes** that share no memory
and communicate only by messages — the model used on real clusters. On a laptop
`mpiexec -n 8` simply starts 8 processes on the same machine.

| Strategy | How it works |
|---|---|
| `static` | rank *r* computes rows `[r·H/P, (r+1)·H/P)`; all results are sent to rank 0 |
| `cyclic` | rows dealt round-robin in chunks; results sent to rank 0 |
| `dynamic` | **master–worker**: rank 0 only hands out chunks; a worker that sends back a result immediately gets the next chunk |

```
master (rank 0)                      worker (rank 1..P-1)
  send chunk to every worker  ───>   receive chunk, compute rows
  loop: receive result        <───   send rows back
        send next chunk / STOP ───>  ...until STOP
```

**Install** — Windows: `.\setup.bat -WithMPI` (installs Microsoft MPI + SDK via winget, needs an
admin prompt), then open a **new** terminal and run `.\setup.bat` again.
Ubuntu/WSL: `sudo apt install -y libopenmpi-dev openmpi-bin` then `./setup.sh`.

Once installed, `run` automatically builds `fractal_mpi`, adds MPI ownership maps and MPI lines
to the graphs. Manual use:

```powershell
mpiexec -n 8 build\fractal_mpi.exe --strategy dynamic --image results\mpi
```

---

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `setup.bat` says Python not found | install Python 3.9+ with *Add to PATH*, open a new terminal |
| "running scripts is disabled on this system" | use the `.bat` files (they bypass the policy for this script only) |
| compiler download very slow / fails | install MSYS2 instead: `winget install MSYS2.MSYS2`, then in the MSYS2 UCRT64 shell `pacman -S mingw-w64-ucrt-x86_64-gcc` — `setup.bat` finds `C:\msys64\ucrt64\bin\g++.exe` automatically |
| antivirus blocks `fractal_omp.exe` | it is built locally from `src/`; allow it or add the project folder as an exception |
| timings jump around | plug the laptop in, close other programs, Windows power mode *Best performance*, use `--preset large` |
| speedup stops growing above N/2 threads | expected: hyper-threads share a physical core |
| MPI not detected after installing | open a new terminal (environment variables), then `.\setup.bat` |
| `./setup.sh: Permission denied` | `bash setup.sh` |

---

## 9. Glossary

* **OpenMP** — compiler directives (`#pragma omp ...`) that split loops over threads sharing memory.
* **MPI** — Message Passing Interface; separate processes exchange data by sending messages.
* **Static scheduling** — work is divided before the loop starts.
* **Dynamic scheduling / load balancing** — work is handed out while running, to whichever thread is free.
* **Work stealing** — idle threads take work from the queues of busy threads.
* **Chunk** — number of rows handed out at once.
* **Speedup / efficiency** — see [4.3](#43-what-is-measured).
* **Amdahl's law** — speedup is limited by the part that cannot run in parallel; here that is
  almost nothing, so the main limit is *imbalance* and the number of physical cores.
* **SMT / hyper-threading** — one physical core running two threads; gives extra throughput, not 2×.
