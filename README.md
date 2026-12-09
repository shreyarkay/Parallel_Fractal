# Parallel Fractal Generation & Dynamic Load Balancing

A High Performance Computing project that renders the **Mandelbrot set** in parallel and
compares **static** and **dynamic load balancing**. Besides timings it produces images that
show *which thread computed which pixel*, a timeline of every thread, and speedup graphs.

* **C++17 + OpenMP**: 6 scheduling strategies running on all CPU cores
* **MPI** *(optional)*: the same problem with separate processes (master–worker)
* **Python**: one command builds, runs, benchmarks and creates an HTML report

<p align="center"><img src="docs/images/animation.gif" width="850"></p>
<p align="center"><i>Rendering replayed from real timings. Static (left): the middle threads are
still working while the others sit idle. Dynamic (right): all threads finish together.</i></p>

---

## 1. Setup and run

### Windows

Requirement: [Python 3.9+](https://www.python.org/downloads/) (tick **"Add python.exe to PATH"**
during installation).

```powershell
git clone https://github.com/shreyarkay/Parallel_Fractal.git
cd Parallel_Fractal
.\setup.bat
.\run.bat
```

`setup.bat` performs a one-time setup:

| Step | What it does |
|---|---|
| 1 | creates a Python virtual environment (`.venv`) with numpy, matplotlib and pillow |
| 2 | finds a C++ compiler with OpenMP. If none is installed, downloads a portable GCC (~264 MB) into `.tools` |
| 3 | asks whether to install Microsoft MPI (optional) |
| 4 | compiles the C++ programs into `build` |

`run.bat` builds, renders the images, runs the benchmark (1–3 minutes) and opens
`results\report.html` in the browser.

### Linux / WSL / macOS

```bash
sudo apt install -y g++ python3-venv      # macOS: brew install gcc
./setup.sh
./run.sh
```

### Google Colab

[![Open in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/shreyarkay/Parallel_Fractal/blob/main/Parallel_Fractal_Colab.ipynb)

The notebook `Parallel_Fractal_Colab.ipynb` runs the same pipeline in the browser with no local
installation. Colab machines usually have only 2 CPU cores, so use it to try the project; use a
multi-core machine for scaling results.

### Saving your results to the repo

After a run on your own machine:

```powershell
.\run.bat docs
git add docs
git commit -m "Benchmark results"
git push
```

This copies your images and graphs into `docs/images` and writes `docs/RESULTS.md`
with the CPU, timings and speedup tables of that run.

---

## 2. Output

Everything is written to `results/`:

| File | Contents |
|---|---|
| `report.html` | all results on one page |
| `images/gallery_*_fractal.png` | the full set and three zoomed regions |
| `images/<strategy>_owner.png` | fractal tinted by the thread that computed each row |
| `images/<strategy>_work.png` | iterations per pixel (where the work is) |
| `plots/` | animation, thread timeline, work per thread, speedup, efficiency, imbalance, chunk size |
| `summary.csv` | all measurements (opens in Excel) |

### Example output

| Fractal | Work per pixel (white = expensive) |
|---|---|
| ![](docs/images/fractal_full.png) | ![](docs/images/work_map.png) |
| **Static scheduling** (colour = thread) | **Dynamic scheduling** (colour = thread) |
| ![](docs/images/owner_static.png) | ![](docs/images/owner_dynamic.png) |

The black inside of the set costs the most work. With static scheduling it falls on the few
threads whose band crosses the middle. With dynamic scheduling it is shared by all threads.

**Thread timeline**: coloured = computing, empty = idle, vertical line = finish time.

![](docs/images/timeline.png)

| Speedup | Load imbalance |
|---|---|
| ![](docs/images/speedup.png) | ![](docs/images/imbalance.png) |

---

## 3. How it works

### The problem

Each pixel is a complex number `c`. Starting from `z = 0`, the program repeats `z = z² + c`
until `|z|` exceeds 2 (the point escapes and is coloured by speed) or the iteration limit is
reached (the point is inside the set and coloured black).

All pixels are independent, so the work parallelises easily. However, **the cost per pixel
varies from 1 to the iteration limit** and is only known after computing it. Splitting the
image into equal parts therefore gives threads unequal work, which is the load-balancing problem.

### Strategies

One image row is one unit of work. The strategies differ only in how rows are assigned to threads:

| Strategy | Type | How rows are assigned |
|---|---|---|
| `static` | static | one equal block of rows per thread, decided in advance |
| `cyclic` | static | rows dealt round-robin (row *i* → thread *i mod T*) |
| `dynamic` | dynamic | a free thread takes the next 4 rows (OpenMP `schedule(dynamic)`) |
| `guided` | dynamic | like dynamic, but chunks start large and shrink |
| `queue` | dynamic | hand-written version of dynamic: a shared atomic counter |
| `steal` | dynamic | each thread owns a block; an idle thread steals half of another thread's remaining rows |

```cpp
// OpenMP versions share one loop; only the schedule changes
#pragma omp parallel for schedule(runtime)
for (int y = 0; y < H; ++y) compute_row(y);
```

### What is measured

The program records the thread, start time and end time of every row.

| Metric | Formula | Meaning |
|---|---|---|
| Speedup | serial time ÷ parallel time | how much faster than one thread |
| Efficiency | speedup ÷ threads | how well the threads are used (100% = ideal) |
| Imbalance | busiest thread time ÷ average thread time | 1.00 = perfectly balanced |

Each test runs once untimed (warm-up) and then three times, and the median is reported.

### What to expect

* **Static** has the highest imbalance and the lowest speedup; adding threads helps little.
* **Dynamic, queue and steal** reach an imbalance close to 1.00 and the best speedup.
* **Chunk size** is a trade-off: small chunks balance well, very large chunks behave like static.
* Speedup flattens beyond the number of physical cores, because hyper-threads share a core.
* On CPUs with **performance and efficiency cores** (e.g. Intel 12th gen and newer), static
  scheduling is unbalanced even for equal work, because E-cores are slower. Dynamic scheduling
  automatically gives the faster cores more rows.

### MPI version (optional)

`src/fractal_mpi.cpp` solves the same problem with separate processes that communicate only
by messages, as on a cluster. In `dynamic` mode, rank 0 is a **master** that hands out chunks
of rows, and each **worker** asks for the next chunk when it finishes. On a single machine,
`mpiexec -n 8` runs 8 processes.

Install it with `setup.bat -WithMPI` on Windows (then open a new terminal and run `setup.bat`
again) or with `sudo apt install libopenmpi-dev openmpi-bin` on
Linux. `run` then includes MPI results automatically.

---

## 4. Project structure

```
src/
  common.hpp          Mandelbrot kernel, timing records, PNG image output
  fractal_omp.cpp     OpenMP program: all strategies
  fractal_mpi.cpp     MPI program: static, cyclic, master-worker
tools/
  hpc.py              build / render / bench / report (run.bat calls this)
  report.py           graphs, animation, report.html, docs export
setup.bat, setup.sh   one-time setup
run.bat, run.sh       run the project
Parallel_Fractal_Colab.ipynb   Google Colab notebook
docs/                 images and results shown in this README
```

Created when you run setup and the project, and not stored in git: `.venv/`, `.tools/`,
`build/`, `results/`.

## 5. Commands

| Command | What it does |
|---|---|
| `run.bat` | everything: build, images, benchmark, report |
| `run.bat --preset quick` | small fast run (~10 s) for testing |
| `run.bat --preset large` | 4K image, more work, clearer differences (~10 min) |
| `run.bat render` | images only |
| `run.bat bench` | benchmark only |
| `run.bat report` | rebuild graphs and report from existing results |
| `run.bat docs` | copy results into `docs/` for the README |
| `run.bat check` | show detected CPU, compiler and MPI |
| `run.bat clean` | delete `build/` and `results/` |

On Linux and macOS, use `./run.sh` with the same arguments. The program can also be run directly, for example
`build\fractal_omp.exe --strategy dynamic --threads 8 --region seahorse --image out`
(see `--help`).

## 6. Troubleshooting

| Problem | Fix |
|---|---|
| Python not found | install Python 3.9+ with "Add to PATH", then open a new terminal |
| "running scripts is disabled" | use the `.bat` files, not the `.ps1` files |
| Compiler download slow or failing | install MSYS2 (`winget install MSYS2.MSYS2`), then run `pacman -S mingw-w64-ucrt-x86_64-gcc` in the MSYS2 UCRT64 shell; setup finds it automatically |
| Timings vary between runs | plug in the charger, close other apps, set Windows power mode to *Best performance* |
