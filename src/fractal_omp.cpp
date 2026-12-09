// fractal_omp.cpp - shared-memory parallel Mandelbrot with OpenMP.
//
// One image row is one unit of work. Strategies:
//   serial   one thread, the baseline for speedup
//   static   OpenMP schedule(static): one contiguous block of rows per thread
//   cyclic   OpenMP schedule(static, chunk): rows dealt round-robin
//   dynamic  OpenMP schedule(dynamic, chunk): idle threads grab the next chunk
//   guided   OpenMP schedule(guided, chunk): chunks start big and shrink
//   queue    hand-written shared work queue (atomic counter) - what "dynamic" does inside
//   steal    hand-written work stealing: each thread owns a block of rows; when it
//            runs out it steals half of the remaining rows of another thread
//
// Every run prints one JSON line with the wall time and per-thread busy time.
#if defined(_WIN32) && !defined(_WIN32_WINNT)
#define _WIN32_WINNT 0x0A00  // Windows 10+ API (power throttling control)
#endif
#include "common.hpp"

#include <omp.h>

#ifdef _WIN32
#include <windows.h>
#endif

#include <atomic>
#include <mutex>
#include <random>

using namespace frac;

static int default_chunk(const std::string& s) {
    if (s == "cyclic" || s == "guided") return 1;
    if (s == "dynamic" || s == "queue" || s == "steal") return 4;
    return 0;  // serial / static: not used
}

static RunResult run(const View& v, const std::string& strategy, int threads, int chunk,
                     std::vector<float>& mu) {
    RunResult res;
    res.rows.assign(v.H, RowRecord{});
    res.workers = strategy == "serial" ? 1 : threads;
    double t0 = 0;

    auto do_row = [&](int y, int tid) {
        double a = omp_get_wtime();
        uint64_t it = compute_row(v, y, &mu[(size_t)y * v.W]);
        double b = omp_get_wtime();
        res.rows[y] = {tid, a - t0, b - t0, it};
    };

    if (strategy == "serial") {
        t0 = omp_get_wtime();
        for (int y = 0; y < v.H; ++y) do_row(y, 0);

    } else if (strategy == "static" || strategy == "cyclic" || strategy == "dynamic" ||
               strategy == "guided") {
        omp_sched_t kind = strategy == "dynamic" ? omp_sched_dynamic
                         : strategy == "guided"  ? omp_sched_guided
                                                 : omp_sched_static;
        omp_set_schedule(kind, strategy == "static" ? 0 : chunk);
        t0 = omp_get_wtime();
#pragma omp parallel for schedule(runtime) num_threads(threads)
        for (int y = 0; y < v.H; ++y) do_row(y, omp_get_thread_num());

    } else if (strategy == "queue") {
        std::atomic<int> next{0};
        t0 = omp_get_wtime();
#pragma omp parallel num_threads(threads)
        {
            int tid = omp_get_thread_num();
            for (;;) {
                int start = next.fetch_add(chunk);
                if (start >= v.H) break;
                int end = std::min(start + chunk, v.H);
                for (int y = start; y < end; ++y) do_row(y, tid);
            }
        }

    } else if (strategy == "steal") {
        struct alignas(64) Range {  // one per thread, own cache line
            std::mutex m;
            int lo = 0, hi = 0;
        };
        std::vector<Range> q(threads);
        for (int i = 0; i < threads; ++i) {
            q[i].lo = (int)((long long)v.H * i / threads);
            q[i].hi = (int)((long long)v.H * (i + 1) / threads);
        }
        std::atomic<long long> steals{0};
        t0 = omp_get_wtime();
#pragma omp parallel num_threads(threads)
        {
            int me = omp_get_thread_num();
            std::mt19937 rng(1234u + 7919u * (unsigned)me);
            for (;;) {
                int start = -1, end = -1;
                {   // take the next chunk from the front of my own range
                    std::lock_guard<std::mutex> g(q[me].m);
                    if (q[me].lo < q[me].hi) {
                        start = q[me].lo;
                        end = std::min(start + chunk, q[me].hi);
                        q[me].lo = end;
                    }
                }
                if (start >= 0) {
                    for (int y = start; y < end; ++y) do_row(y, me);
                    continue;
                }
                // my range is empty: steal the back half of a victim's range
                bool stolen = false;
                int first = (int)(rng() % (unsigned)threads);
                for (int k = 0; k < threads && !stolen; ++k) {
                    int victim = (first + k) % threads;
                    if (victim == me) continue;
                    int lo = 0, hi = 0;
                    {
                        std::lock_guard<std::mutex> g(q[victim].m);
                        int left = q[victim].hi - q[victim].lo;
                        if (left > 0) {
                            int take = (left + 1) / 2;
                            hi = q[victim].hi;
                            lo = hi - take;
                            q[victim].hi = lo;
                        }
                    }
                    if (hi > lo) {
                        std::lock_guard<std::mutex> g(q[me].m);
                        q[me].lo = lo;
                        q[me].hi = hi;
                        stolen = true;
                        steals.fetch_add(1);
                    }
                }
                if (!stolen) break;  // nothing left anywhere
            }
        }
        res.steals = steals.load();

    } else {
        throw std::runtime_error("unknown strategy: " + strategy);
    }
    res.wall = omp_get_wtime() - t0;
    return res;
}

int main(int argc, char** argv) {
    Options o;
    try {
        o = parse_args(argc, argv);
    } catch (const std::exception& e) {
        std::fprintf(stderr, "error: %s (use --help)\n", e.what());
        return 2;
    }
    if (o.help) {
        std::printf("usage: fractal_omp [options]\n"
                    "  --strategy S             serial | static | cyclic | dynamic | guided | queue | steal\n"
                    "  --threads T              number of threads (default: all hardware threads)\n%s",
                    common_usage());
        return 0;
    }
#ifdef _WIN32
    // Windows 11 may run console programs in "efficiency mode" (EcoQoS) at low clock
    // speed when they are not in the foreground. Opt out so timings are comparable.
    PROCESS_POWER_THROTTLING_STATE pt = {};
    pt.Version = PROCESS_POWER_THROTTLING_CURRENT_VERSION;
    pt.ControlMask = PROCESS_POWER_THROTTLING_EXECUTION_SPEED;
    pt.StateMask = 0;
    SetProcessInformation(GetCurrentProcess(), ProcessPowerThrottling, &pt, sizeof(pt));
#endif
    omp_set_dynamic(0);
    int threads = o.threads > 0 ? o.threads : omp_get_max_threads();
    int chunk = o.chunk > 0 ? o.chunk : default_chunk(o.strategy);
    if (chunk <= 0) chunk = 1;
    View v = make_view(o);
    std::vector<float> mu((size_t)v.W * v.H);

    // start the thread pool once so the first timed run does not pay for it
#pragma omp parallel num_threads(threads)
    { volatile int warm = omp_get_thread_num(); (void)warm; }

    try {
        RunResult last;
        for (int w = 0; w < o.warmup; ++w) run(v, o.strategy, threads, chunk, mu);
        for (int rep = 0; rep < o.repeat; ++rep) {
            last = run(v, o.strategy, threads, chunk, mu);
            print_summary("omp", o.strategy, o.strategy == "static" || o.strategy == "serial" ? 0 : chunk,
                          v, last, rep);
        }
        if (!o.image_prefix.empty()) write_images(o.image_prefix, v, mu, last);
        if (!o.row_log.empty()) write_row_log(o.row_log, last);
    } catch (const std::exception& e) {
        std::fprintf(stderr, "error: %s\n", e.what());
        return 1;
    }
    return 0;
}
