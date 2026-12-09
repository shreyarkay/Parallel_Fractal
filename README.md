# Parallel Fractal Generation & Dynamic Load Balancing

Renders the **Mandelbrot set** in parallel (C++ / OpenMP) and compares **static** vs **dynamic
load balancing**, showing which thread computed which pixel, how long each thread worked,
and the resulting speedup. Runs on any normal laptop with no GPU and no admin rights.

<p align="center"><img src="docs/images/animation.gif" width="850"></p>
<p align="center"><i>Static (left): middle threads still busy while others sit idle.
Dynamic (right): all threads finish together.</i></p>

## Quick start

**Windows** (needs [Python 3.9+](https://www.python.org/downloads/) with "Add to PATH" ticked)

```powershell
git clone https://github.com/shreyarkay/Parallel_Fractal.git
cd Parallel_Fractal
.\setup.bat      # one time: Python venv + portable C++ compiler, all inside the folder
.\run.bat        # build, render, benchmark, open results\report.html
```

**Linux / WSL / macOS**

```bash
sudo apt install -y g++ python3-venv     # macOS: brew install gcc
./setup.sh
./run.sh
```

Use `run.bat --preset quick` for a fast test (~10 s). A full run takes ~1.5 min.

## Output

Everything ends up in `results/`. Open **`report.html`** for the full demo page.

| Fractal | Work per pixel (white = expensive) |
|---|---|
| ![](docs/images/fractal_full.png) | ![](docs/images/work_map.png) |
| **Static: each colour = one thread** | **Dynamic: threads take small chunks** |
| ![](docs/images/owner_static.png) | ![](docs/images/owner_dynamic.png) |

The black inside of the set is the expensive part. With static scheduling it falls on the
middle threads only, while dynamic scheduling spreads it across all threads.

## Results

AMD Ryzen 7 7435HS (8 cores / 16 threads), 1920×1080, 16 threads. Serial: 1.214 s.

| Strategy | Time | Speedup | Imbalance* |
|---|---:|---:|---:|
| static | 0.186 s | 6.5× | 2.30 |
| cyclic | 0.117 s | 10.4× | 1.26 |
| guided | 0.109 s | 11.1× | 1.25 |
| work stealing | 0.092 s | 13.2× | 1.05 |
| **dynamic** | **0.087 s** | **14.0×** | **1.00** |

\* busiest thread time ÷ average thread time (1.00 = perfectly balanced)

![](docs/images/timeline.png)

![](docs/images/speedup.png)

**Takeaway:** the cost of each pixel ranges from 1 to 1500 iterations, so splitting the
image equally (static) leaves most threads idle. Handing out work at runtime (dynamic) keeps
every thread busy and roughly doubles the speedup.

## How it works

Each pixel `c` is iterated with `z = z² + c` until it escapes or reaches the limit. One image
row is one unit of work. The strategies differ only in how rows are given to threads:

| Strategy | How rows are assigned |
|---|---|
| `static` | one equal block of rows per thread, fixed in advance |
| `cyclic` | rows dealt round-robin, fixed in advance |
| `dynamic` | a free thread grabs the next 4 rows (OpenMP `schedule(dynamic)`) |
| `guided` | like dynamic, but chunks start large and shrink |
| `queue` | hand-written version of dynamic using an atomic counter |
| `steal` | each thread has its own rows; an idle thread steals half of another's |

An optional **MPI** version (`src/fractal_mpi.cpp`) does the same with separate processes and
a master–worker scheme. Install it with `setup.bat -WithMPI` (Windows) or
`sudo apt install libopenmpi-dev openmpi-bin` (Linux).

## Project structure

```
src/fractal_omp.cpp   OpenMP program (all strategies)
src/fractal_mpi.cpp   MPI program (optional)
src/common.hpp        Mandelbrot kernel, timing, image output
tools/hpc.py          build / render / bench / report  (run.bat calls this)
tools/report.py       graphs, animation, report.html
setup.* / run.*       one-click setup and run
```

Useful commands: `run.bat render` (images only), `run.bat bench`, `run.bat check`,
`run.bat clean`, `build\fractal_omp.exe --help`.
