# Course mapping: MCE331TA High Performance Computing

How each unit of the syllabus is used in this project. **Implemented** topics are in the code and
measured by the benchmark and the dashboard; **Discussed** topics are analysed here but not implemented.

## Unit I: Fundamentals of computer design

| Topic | Status | Where it appears |
|---|---|---|
| Quantitative principles: speedup and Amdahl's law | Implemented | Speedup, efficiency and the Karp–Flatt serial fraction are computed for every run. The strategy comparison fits Amdahl's law to the measured speedups and reports the serial fraction *f* and the speedup limit 1/*f*. |
| Classes of computers | Implemented | Runs on a multicore laptop CPU, a small symmetric shared-memory multiprocessor. The CPU, its cores and hardware threads are detected at run time (`run.bat check`). |
| Trends in power | Implemented | Laptop CPUs change clock speed with power and temperature, and Windows may throttle background programs (EcoQoS). The engine opts out of power throttling and does an untimed warm-up run so measurements are stable. |
| Pipelining and hazards | Discussed | Each pixel's loop `z → z² + c` is a chain of read-after-write data hazards: step *n*+1 needs the result of step *n*. Parallelism therefore comes from independent pixels, not from inside one pixel. |

## Unit II: Multiprocessors and thread-level parallelism

| Topic | Status | Where it appears |
|---|---|---|
| Symmetric shared-memory architecture | Implemented | All OpenMP threads write into one shared image buffer; no data is copied between threads. The logical CPU of every row is recorded and shown in the dashboard. |
| Cache coherence and false sharing | Implemented | Work-stealing ranges are aligned to 64-byte cache lines (`alignas(64)`) so the locks of different threads never share a line. Each row is a separate block of memory, so threads write to different cache lines. |
| Performance of SMP: cores vs hardware threads | Implemented | Speedup grows almost linearly up to the number of physical cores, then more slowly, because two hardware threads (SMT) share one core. Visible in the speedup chart of the comparison. |
| Heterogeneous cores (P-cores and E-cores) | Implemented | On hybrid CPUs the dashboard shows throughput per thread and core type. Static scheduling cannot adapt to slower cores; dynamic scheduling gives faster cores more rows automatically. |

## Unit III: Parallel algorithm design and OpenMP

| Topic | Status | Where it appears |
|---|---|---|
| Decomposition and task characteristics | Implemented | Data decomposition: one image row is one task. Tasks are independent, but their sizes vary widely (from a few thousand to hundreds of thousands of iterations) and are unknown in advance. |
| Mapping techniques for load balancing | Implemented | Static block and cyclic mapping; dynamic mapping with a centralised queue (`schedule(dynamic)` and a hand-written atomic counter) and a distributed scheme (work stealing). |
| Containing interaction overheads | Implemented | Chunk size trades scheduling overhead against balance (chunk-size sweep in the benchmark and dashboard). Work stealing only interacts when a thread runs out of work. |
| OpenMP work-sharing and runtime routines | Implemented | `#pragma omp parallel for` with `schedule(runtime)` and `omp_set_schedule`, `omp_get_wtime`, `omp_get_thread_num`, `omp_get_max_threads`, `omp_set_dynamic`. |
| OpenMP data scoping | Implemented | `default(none)` with explicit `shared(...)` and `firstprivate(...)` clauses, and `reduction(+ : total)` for the iteration count, checked against the per-row sum. |
| OpenMP synchronization | Implemented | `#pragma omp atomic capture` for the shared work counter, `#pragma omp atomic` for the steal counter, and `omp_lock_t` locks around each thread's work range. |

## Unit IV: Message passing (MPI)

| Topic | Status | Where it appears |
|---|---|---|
| Message-passing master–worker | Implemented | `src/fractal_mpi.cpp`: rank 0 hands out chunks of rows; workers return results with `MPI_Send`/`MPI_Recv` and receive the next chunk (`MPI_ANY_SOURCE`, separate tags for work and stop). Optional: needs an MPI installation. |
| Static decomposition with result gathering | Implemented | Static and cyclic MPI modes: every rank computes its own rows and the results are collected on rank 0 (`MPI_Probe` + `MPI_Get_count` for variable-size messages). |

## Unit V: GPU programming

| Topic | Status | Where it appears |
|---|---|---|
| CUDA threads, blocks and grids | Discussed | One CUDA thread per pixel, 16×16 thread blocks, and a grid that covers the image. |
| Warps and divergence | Discussed | The 32 threads of a warp execute together, so a warp is as slow as its most expensive pixel. Near the set boundary, neighbouring pixels need very different iteration counts: the same load imbalance, at warp level. The block scheduler on the streaming multiprocessors then balances blocks dynamically, like `schedule(dynamic)`. |
