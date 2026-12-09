// fractal_mpi.cpp - distributed-memory parallel Mandelbrot with MPI.
//
// Each process is a separate program with its own memory, as on a cluster;
// running "mpiexec -n 8" on one laptop works exactly the same way.
//
//   static   rank r computes one contiguous block of rows, results gathered on rank 0
//   cyclic   rows dealt round-robin in chunks, results gathered on rank 0
//   dynamic  master-worker: rank 0 only hands out chunks of rows; whichever worker
//            finishes first asks for more (needs at least 2 processes)
#include "common.hpp"

#include <mpi.h>

using namespace frac;

enum Tag { TAG_WORK = 1, TAG_STOP = 2, TAG_META = 3, TAG_DATA = 4 };

// Rows a rank computes for static / cyclic.
static std::vector<int> my_rows(const std::string& s, int H, int rank, int size, int chunk) {
    std::vector<int> rows;
    if (s == "static") {
        int lo = (int)((long long)H * rank / size), hi = (int)((long long)H * (rank + 1) / size);
        for (int y = lo; y < hi; ++y) rows.push_back(y);
    } else {
        for (int y = 0; y < H; ++y)
            if ((y / chunk) % size == rank) rows.push_back(y);
    }
    return rows;
}

// Computes rows into a contiguous buffer; meta = 4 doubles per row (y, start, end, iters).
static void compute_rows(const View& v, const std::vector<int>& rows, double t0,
                         std::vector<float>& data, std::vector<double>& meta) {
    data.resize(rows.size() * (size_t)v.W);
    meta.resize(rows.size() * 4);
    for (size_t i = 0; i < rows.size(); ++i) {
        double a = MPI_Wtime() - t0;
        uint64_t it = compute_row(v, rows[i], &data[i * v.W]);
        double b = MPI_Wtime() - t0;
        meta[4 * i] = rows[i]; meta[4 * i + 1] = a; meta[4 * i + 2] = b; meta[4 * i + 3] = (double)it;
    }
}

static void store(const View& v, int worker, const std::vector<double>& meta, const float* data,
                  std::vector<float>& mu, RunResult& res) {
    for (size_t i = 0; i < meta.size() / 4; ++i) {
        int y = (int)meta[4 * i];
        std::copy(data + i * v.W, data + (i + 1) * v.W, mu.begin() + (size_t)y * v.W);
        res.rows[y] = {worker, meta[4 * i + 1], meta[4 * i + 2], (uint64_t)meta[4 * i + 3]};
    }
}

static RunResult run_static(const View& v, const std::string& s, int chunk, int rank, int size,
                            std::vector<float>& mu) {
    RunResult res;
    res.workers = size;
    MPI_Barrier(MPI_COMM_WORLD);
    double t0 = MPI_Wtime();
    std::vector<float> data;
    std::vector<double> meta;
    compute_rows(v, my_rows(s, v.H, rank, size, chunk), t0, data, meta);
    if (rank != 0) {
        MPI_Send(meta.data(), (int)meta.size(), MPI_DOUBLE, 0, TAG_META, MPI_COMM_WORLD);
        MPI_Send(data.data(), (int)data.size(), MPI_FLOAT, 0, TAG_DATA, MPI_COMM_WORLD);
        return res;
    }
    res.rows.assign(v.H, RowRecord{});
    store(v, 0, meta, data.data(), mu, res);
    for (int src = 1; src < size; ++src) {
        MPI_Status st;
        MPI_Probe(src, TAG_META, MPI_COMM_WORLD, &st);
        int n = 0;
        MPI_Get_count(&st, MPI_DOUBLE, &n);
        std::vector<double> m(n);
        MPI_Recv(m.data(), n, MPI_DOUBLE, src, TAG_META, MPI_COMM_WORLD, MPI_STATUS_IGNORE);
        std::vector<float> d((size_t)(n / 4) * v.W);
        MPI_Recv(d.data(), (int)d.size(), MPI_FLOAT, src, TAG_DATA, MPI_COMM_WORLD, MPI_STATUS_IGNORE);
        store(v, src, m, d.data(), mu, res);
    }
    res.wall = MPI_Wtime() - t0;
    return res;
}

static RunResult run_master_worker(const View& v, int chunk, int rank, int size,
                                   std::vector<float>& mu) {
    RunResult res;
    res.workers = size - 1;
    res.first_id = 1;
    MPI_Barrier(MPI_COMM_WORLD);
    double t0 = MPI_Wtime();

    if (rank != 0) {  // ---------------- worker
        std::vector<float> data;
        std::vector<double> meta;
        for (;;) {
            int job[2];
            MPI_Status st;
            MPI_Recv(job, 2, MPI_INT, 0, MPI_ANY_TAG, MPI_COMM_WORLD, &st);
            if (st.MPI_TAG == TAG_STOP) break;
            std::vector<int> rows;
            for (int y = job[0]; y < job[0] + job[1]; ++y) rows.push_back(y);
            compute_rows(v, rows, t0, data, meta);
            MPI_Send(meta.data(), (int)meta.size(), MPI_DOUBLE, 0, TAG_META, MPI_COMM_WORLD);
            MPI_Send(data.data(), (int)data.size(), MPI_FLOAT, 0, TAG_DATA, MPI_COMM_WORLD);
        }
        return res;
    }

    // ------------------------------------ master
    res.rows.assign(v.H, RowRecord{});
    int next = 0, active = 0;
    auto send_job = [&](int dest) {
        if (next < v.H) {
            int job[2] = {next, std::min(chunk, v.H - next)};
            next += job[1];
            MPI_Send(job, 2, MPI_INT, dest, TAG_WORK, MPI_COMM_WORLD);
            return true;
        }
        int none[2] = {0, 0};
        MPI_Send(none, 2, MPI_INT, dest, TAG_STOP, MPI_COMM_WORLD);
        return false;
    };
    for (int w = 1; w < size; ++w)
        if (send_job(w)) ++active;
    std::vector<double> meta(4 * (size_t)chunk);
    std::vector<float> data((size_t)chunk * v.W);
    while (active > 0) {
        MPI_Status st;
        MPI_Recv(meta.data(), (int)meta.size(), MPI_DOUBLE, MPI_ANY_SOURCE, TAG_META, MPI_COMM_WORLD, &st);
        int n = 0;
        MPI_Get_count(&st, MPI_DOUBLE, &n);
        int src = st.MPI_SOURCE;
        if (!send_job(src)) --active;  // hand out the next chunk before unpacking this one
        MPI_Recv(data.data(), (n / 4) * v.W, MPI_FLOAT, src, TAG_DATA, MPI_COMM_WORLD, MPI_STATUS_IGNORE);
        std::vector<double> m(meta.begin(), meta.begin() + n);
        store(v, src, m, data.data(), mu, res);
    }
    res.wall = MPI_Wtime() - t0;
    return res;
}

int main(int argc, char** argv) {
    MPI_Init(&argc, &argv);
    int rank = 0, size = 1;
    MPI_Comm_rank(MPI_COMM_WORLD, &rank);
    MPI_Comm_size(MPI_COMM_WORLD, &size);

    Options o;
    try {
        o = parse_args(argc, argv);
        if (o.strategy != "static" && o.strategy != "cyclic" && o.strategy != "dynamic")
            throw std::runtime_error("MPI strategies: static | cyclic | dynamic");
        if (o.strategy == "dynamic" && size < 2)
            throw std::runtime_error("dynamic (master-worker) needs at least 2 processes");
    } catch (const std::exception& e) {
        if (rank == 0) std::fprintf(stderr, "error: %s (use --help)\n", e.what());
        MPI_Finalize();
        return 2;
    }
    if (o.help) {
        if (rank == 0)
            std::printf("usage: mpiexec -n P fractal_mpi [options]\n"
                        "  --strategy S             static | cyclic | dynamic (master-worker)\n%s",
                        common_usage());
        MPI_Finalize();
        return 0;
    }
    int chunk = o.chunk > 0 ? o.chunk : (o.strategy == "dynamic" ? 4 : 1);
    View v = make_view(o);
    std::vector<float> mu(rank == 0 ? (size_t)v.W * v.H : 0);

    RunResult last;
    for (int rep = -o.warmup; rep < o.repeat; ++rep) {
        if (rep < 0) {  // untimed warm-up
            if (o.strategy == "dynamic") run_master_worker(v, chunk, rank, size, mu);
            else run_static(v, o.strategy, chunk, rank, size, mu);
            continue;
        }
        last = o.strategy == "dynamic" ? run_master_worker(v, chunk, rank, size, mu)
                                       : run_static(v, o.strategy, chunk, rank, size, mu);
        if (rank == 0)
            print_summary("mpi", o.strategy, o.strategy == "static" ? 0 : chunk, v, last, rep);
    }
    if (rank == 0) {
        try {
            if (!o.image_prefix.empty()) write_images(o.image_prefix, v, mu, last);
            if (!o.row_log.empty()) write_row_log(o.row_log, last);
        } catch (const std::exception& e) {
            std::fprintf(stderr, "error: %s\n", e.what());
        }
    }
    MPI_Finalize();
    return 0;
}
