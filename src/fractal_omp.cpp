// fractal_omp.cpp - shared-memory parallel fractal rendering with OpenMP.
//
// One image row is one unit of work (data decomposition, Unit III). Strategies
// map rows to threads in different ways (mapping techniques for load balancing):
//   serial   one thread, the baseline for speedup
//   static   schedule(static): one contiguous block of rows per thread
//   cyclic   schedule(static, chunk): rows dealt round-robin
//   dynamic  schedule(dynamic, chunk): idle threads grab the next chunk
//   guided   schedule(guided, chunk): chunks start big and shrink
//   queue    hand-written centralised work queue: "#pragma omp atomic capture"
//   steal    hand-written distributed work stealing: per-thread ranges guarded by
//            OpenMP locks (omp_lock_t); idle threads steal half of a victim's rows
//
// OpenMP features used: parallel / for work-sharing, schedule(runtime) with
// omp_set_schedule, reduction, default(none) + shared/firstprivate data scoping,
// atomic, locks, and runtime routines (omp_get_wtime, omp_get_thread_num, ...).
// Every run prints one JSON line with the wall time and per-thread busy time.
#if defined(_WIN32) && !defined(_WIN32_WINNT)
#define _WIN32_WINNT 0x0A00  // Windows 10+ API (power throttling control)
#endif
#include "common.hpp"

#include <omp.h>

#include <random>

using namespace frac;

static int default_chunk(const std::string& s) {
    if (s == "cyclic" || s == "guided") return 1;
    if (s == "dynamic" || s == "queue" || s == "steal") return 4;
    return 0;  // serial / static: not used
}

// Computes one row and records who computed it, where, and when.
struct RowTask {
    const View& v;
    std::vector<float>& mu;
    std::vector<RowRecord>& rows;
    double t0;
    uint64_t operator()(int y, int tid) const {
        RowRecord rec;
        rec.worker = tid;
        rec.cpu = current_cpu();
        rec.start = omp_get_wtime() - t0;
        rec.iters = compute_row(v, y, &mu[(size_t)y * v.W]);
        rec.end = omp_get_wtime() - t0;
        rows[y] = rec;  // each row is written by exactly one thread
        return rec.iters;
    }
};

static RunResult run(const View& v, const std::string& strategy, int threads, int chunk,
                     std::vector<float>& mu) {
    RunResult res;
    res.rows.assign(v.H, RowRecord{});
    res.workers = strategy == "serial" ? 1 : threads;
    const int H = v.H;
    double t0 = omp_get_wtime();

    if (strategy == "serial") {
        RowTask task{v, mu, res.rows, t0 = omp_get_wtime()};
        for (int y = 0; y < H; ++y) task(y, 0);

    } else if (strategy == "static" || strategy == "cyclic" || strategy == "dynamic" ||
               strategy == "guided") {
        // Work-sharing loop. The schedule is chosen at run time, so one loop
        // serves all four built-in strategies.
        omp_sched_t kind = strategy == "dynamic" ? omp_sched_dynamic
                         : strategy == "guided"  ? omp_sched_guided
                                                 : omp_sched_static;
        omp_set_schedule(kind, strategy == "static" ? 0 : chunk);
        unsigned long long total = 0;
        t0 = omp_get_wtime();
        const RowTask task{v, mu, res.rows, t0};
#pragma omp parallel for schedule(runtime) num_threads(threads) default(none) \
    shared(task) firstprivate(H) reduction(+ : total)
        for (int y = 0; y < H; ++y) total += task(y, omp_get_thread_num());
        res.reduced_iters = total;

    } else if (strategy == "queue") {
        // Centralised dynamic mapping: one shared counter, advanced atomically.
        int next = 0;
        t0 = omp_get_wtime();
        const RowTask task{v, mu, res.rows, t0};
#pragma omp parallel num_threads(threads) default(none) shared(next, task) firstprivate(H, chunk)
        {
            const int tid = omp_get_thread_num();
            for (;;) {
                int start;
#pragma omp atomic capture
                { start = next; next += chunk; }
                if (start >= H) break;
                const int end = std::min(start + chunk, H);
                for (int y = start; y < end; ++y) task(y, tid);
            }
        }

    } else if (strategy == "steal") {
        // Distributed dynamic mapping: each thread owns a range of rows, padded to
        // its own cache line (avoids false sharing between neighbouring locks).
        struct alignas(64) Range {
            omp_lock_t lock;
            int lo = 0, hi = 0;
        };
        std::vector<Range> q(threads);
        for (int i = 0; i < threads; ++i) {
            omp_init_lock(&q[i].lock);
            q[i].lo = (int)((long long)H * i / threads);
            q[i].hi = (int)((long long)H * (i + 1) / threads);
        }
        long long steals = 0;
        t0 = omp_get_wtime();
        const RowTask task{v, mu, res.rows, t0};
#pragma omp parallel num_threads(threads) default(none) shared(q, steals, task) \
    firstprivate(threads, chunk)
        {
            const int me = omp_get_thread_num();
            std::mt19937 rng(1234u + 7919u * (unsigned)me);
            for (;;) {
                int start = -1, end = -1;
                omp_set_lock(&q[me].lock);  // take the next chunk from my own range
                if (q[me].lo < q[me].hi) {
                    start = q[me].lo;
                    end = std::min(start + chunk, q[me].hi);
                    q[me].lo = end;
                }
                omp_unset_lock(&q[me].lock);
                if (start >= 0) {
                    for (int y = start; y < end; ++y) task(y, me);
                    continue;
                }
                // my range is empty: steal the back half of a victim's range
                bool stolen = false;
                const int first = (int)(rng() % (unsigned)threads);
                for (int k = 0; k < threads && !stolen; ++k) {
                    const int victim = (first + k) % threads;
                    if (victim == me) continue;
                    int lo = 0, hi = 0;
                    omp_set_lock(&q[victim].lock);
                    const int left = q[victim].hi - q[victim].lo;
                    if (left > 0) {
                        hi = q[victim].hi;
                        lo = hi - (left + 1) / 2;
                        q[victim].hi = lo;
                    }
                    omp_unset_lock(&q[victim].lock);
                    if (hi > lo) {
                        omp_set_lock(&q[me].lock);
                        q[me].lo = lo;
                        q[me].hi = hi;
                        omp_unset_lock(&q[me].lock);
                        stolen = true;
#pragma omp atomic
                        steals++;
                    }
                }
                if (!stolen) break;  // nothing left anywhere
            }
        }
        for (Range& r : q) omp_destroy_lock(&r.lock);
        res.steals = steals;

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
