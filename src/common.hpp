// common.hpp - shared code for the OpenMP and MPI fractal programs.
//
//   * command-line options and named fractal regions
//   * the Mandelbrot kernel (one image row at a time = one unit of work)
//   * per-row timing records and the JSON summary printed after each run
//   * image output: fractal, thread-ownership map, work (cost) map
//   * a tiny dependency-free PNG writer (stored/uncompressed deflate)
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <stdexcept>
#include <string>
#include <vector>

namespace frac {

// ---------------------------------------------------------------- regions --
struct Region {
    const char* name;
    double cx, cy, view_width;  // centre and width of the view in the complex plane
    int default_iter;
};

static const Region REGIONS[] = {
    {"full",      -0.60,               0.0,               4.0,     1000},
    {"seahorse",  -0.743643887037151,  0.131825904205330, 0.0030,  2500},
    {"elephant",   0.2820,            -0.0100,            0.0250,  1500},
    {"spiral",    -0.0880,             0.6540,            0.0200,  2000},
};

inline const Region* find_region(const std::string& name) {
    for (const Region& r : REGIONS)
        if (name == r.name) return &r;
    return nullptr;
}

// ---------------------------------------------------------------- options --
struct Options {
    int width = 1920, height = 1080;
    int max_iter = 0;              // 0 = region default
    std::string region = "full";
    std::string strategy = "dynamic";
    int threads = 0;               // OpenMP: 0 = all hardware threads
    int chunk = 0;                 // rows per work unit, 0 = strategy default
    int repeat = 1;
    int warmup = 0;                // untimed runs first (lets the CPU clock ramp up)
    std::string image_prefix;      // writes <prefix>_fractal.png, _owner.png, _work.png
    std::string row_log;           // writes per-row CSV (row,worker,start,end,iters)
    bool help = false;
};

inline Options parse_args(int argc, char** argv) {
    Options o;
    for (int i = 1; i < argc; ++i) {
        std::string k = argv[i];
        if (k == "-h" || k == "--help") { o.help = true; continue; }
        if (k.rfind("--", 0) != 0 || i + 1 >= argc)
            throw std::runtime_error("bad or incomplete argument: " + k);
        std::string v = argv[++i];
        if      (k == "--width")    o.width = std::stoi(v);
        else if (k == "--height")   o.height = std::stoi(v);
        else if (k == "--max-iter") o.max_iter = std::stoi(v);
        else if (k == "--region")   o.region = v;
        else if (k == "--strategy") o.strategy = v;
        else if (k == "--threads")  o.threads = std::stoi(v);
        else if (k == "--chunk")    o.chunk = std::stoi(v);
        else if (k == "--repeat")   o.repeat = std::stoi(v);
        else if (k == "--warmup")   o.warmup = std::stoi(v);
        else if (k == "--image")    o.image_prefix = v;
        else if (k == "--log")      o.row_log = v;
        else throw std::runtime_error("unknown option: " + k);
    }
    if (o.width < 8 || o.height < 8) throw std::runtime_error("image too small");
    if (o.repeat < 1) throw std::runtime_error("--repeat must be >= 1");
    if (o.chunk < 0) throw std::runtime_error("--chunk must be >= 0");
    if (!find_region(o.region)) throw std::runtime_error("unknown region: " + o.region);
    return o;
}

inline const char* common_usage() {
    return
        "  --width W --height H     image size in pixels (default 1920x1080)\n"
        "  --region NAME            full | seahorse | elephant | spiral\n"
        "  --max-iter N             iteration limit (default depends on region)\n"
        "  --chunk C                rows per work unit (0 = strategy default)\n"
        "  --repeat R               timed repetitions; one JSON line per run\n"
        "  --warmup N               untimed runs before timing (default 0)\n"
        "  --image PREFIX           write PREFIX_fractal.png, PREFIX_owner.png, PREFIX_work.png\n"
        "  --log FILE.csv           write per-row timeline (row,worker,start,end,iters)\n";
}

// ------------------------------------------------------------------- view --
struct View {
    int W, H, max_iter;
    double x0, y_top, dx, dy;
    std::string region;
};

inline View make_view(const Options& o) {
    const Region* r = find_region(o.region);
    View v;
    v.W = o.width; v.H = o.height;
    v.max_iter = o.max_iter > 0 ? o.max_iter : r->default_iter;
    double view_h = r->view_width * o.height / o.width;
    v.x0 = r->cx - r->view_width / 2;
    v.y_top = r->cy + view_h / 2;
    v.dx = r->view_width / o.width;
    v.dy = view_h / o.height;
    v.region = o.region;
    return v;
}

// ----------------------------------------------------------------- kernel --
// Computes one image row. mu[x] receives a smooth escape value (or -1 for
// points inside the set). Returns the number of iterations performed, i.e.
// the amount of work this row cost. No cardioid/bulb shortcut on purpose:
// it would hide exactly the load imbalance this project studies.
inline uint64_t compute_row(const View& v, int y, float* mu) {
    const double ci = v.y_top - (y + 0.5) * v.dy;
    uint64_t work = 0;
    for (int x = 0; x < v.W; ++x) {
        const double cr = v.x0 + (x + 0.5) * v.dx;
        double zr = 0, zi = 0, zr2 = 0, zi2 = 0;
        int n = 0;
        while (n < v.max_iter && zr2 + zi2 <= 256.0) {
            zi = 2.0 * zr * zi + ci;
            zr = zr2 - zi2 + cr;
            zr2 = zr * zr;
            zi2 = zi * zi;
            ++n;
        }
        work += (uint64_t)n;
        if (n >= v.max_iter) {
            mu[x] = -1.0f;
        } else {
            double log_zn = 0.5 * std::log(zr2 + zi2);
            double m = n + 1 - std::log2(log_zn);
            mu[x] = (float)std::max(m, 0.0);
        }
    }
    return work;
}

// ---------------------------------------------------------------- records --
struct RowRecord {
    int worker = -1;
    double start = 0, end = 0;  // seconds since the run started
    uint64_t iters = 0;
};

struct RunResult {
    double wall = 0;
    int workers = 1;      // number of workers that compute rows
    int first_id = 0;     // id of the first worker (MPI master-worker: 1)
    long long steals = 0;
    std::vector<RowRecord> rows;
};

inline void print_summary(const char* program, const std::string& strategy, int chunk,
                          const View& v, const RunResult& r, int rep) {
    std::vector<double> busy(r.workers, 0.0);
    std::vector<unsigned long long> work(r.workers, 0), nrows(r.workers, 0);
    for (const RowRecord& rec : r.rows) {
        int w = rec.worker - r.first_id;
        if (w < 0 || w >= r.workers) continue;
        busy[w] += rec.end - rec.start;
        work[w] += rec.iters;
        nrows[w] += 1;
    }
    double sum_busy = 0, max_busy = 0;
    double sum_work = 0, max_work = 0;
    for (int i = 0; i < r.workers; ++i) {
        sum_busy += busy[i]; max_busy = std::max(max_busy, busy[i]);
        sum_work += (double)work[i]; max_work = std::max(max_work, (double)work[i]);
    }
    double avg_busy = sum_busy / r.workers, avg_work = sum_work / r.workers;

    std::printf("{\"program\":\"%s\",\"strategy\":\"%s\",\"workers\":%d,\"chunk\":%d,"
                "\"width\":%d,\"height\":%d,\"max_iter\":%d,\"region\":\"%s\",\"repeat\":%d,"
                "\"wall\":%.6f,\"imbalance\":%.4f,\"work_imbalance\":%.4f,"
                "\"utilization\":%.4f,\"steals\":%lld,\"total_iters\":%.0f",
                program, strategy.c_str(), r.workers, chunk, v.W, v.H, v.max_iter,
                v.region.c_str(), rep, r.wall,
                avg_busy > 0 ? max_busy / avg_busy : 1.0,
                avg_work > 0 ? max_work / avg_work : 1.0,
                r.wall > 0 ? avg_busy / r.wall : 0.0, r.steals, sum_work);
    std::printf(",\"busy\":[");
    for (int i = 0; i < r.workers; ++i) std::printf("%s%.6f", i ? "," : "", busy[i]);
    std::printf("],\"work\":[");
    for (int i = 0; i < r.workers; ++i) std::printf("%s%llu", i ? "," : "", work[i]);
    std::printf("],\"rows\":[");
    for (int i = 0; i < r.workers; ++i) std::printf("%s%llu", i ? "," : "", nrows[i]);
    std::printf("]}\n");
    std::fflush(stdout);
}

inline void write_row_log(const std::string& path, const RunResult& r) {
    FILE* f = std::fopen(path.c_str(), "w");
    if (!f) throw std::runtime_error("cannot write " + path);
    std::fprintf(f, "row,worker,start,end,iters\n");
    for (size_t y = 0; y < r.rows.size(); ++y) {
        const RowRecord& rec = r.rows[y];
        std::fprintf(f, "%zu,%d,%.7f,%.7f,%llu\n", y, rec.worker - r.first_id, rec.start,
                     rec.end, (unsigned long long)rec.iters);
    }
    std::fclose(f);
}

// ------------------------------------------------------------- PNG writer --
inline uint32_t crc32(const uint8_t* data, size_t n, uint32_t crc = 0) {
    static uint32_t table[256];
    static bool init = false;
    if (!init) {
        for (uint32_t i = 0; i < 256; ++i) {
            uint32_t c = i;
            for (int k = 0; k < 8; ++k) c = (c & 1) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
            table[i] = c;
        }
        init = true;
    }
    crc = ~crc;
    for (size_t i = 0; i < n; ++i) crc = table[(crc ^ data[i]) & 0xFF] ^ (crc >> 8);
    return ~crc;
}

inline void put_be32(std::vector<uint8_t>& out, uint32_t v) {
    out.push_back(uint8_t(v >> 24)); out.push_back(uint8_t(v >> 16));
    out.push_back(uint8_t(v >> 8));  out.push_back(uint8_t(v));
}

inline void write_png(const std::string& path, int w, int h, const std::vector<uint8_t>& rgb) {
    // raw scanlines, each prefixed with filter byte 0
    std::vector<uint8_t> raw;
    raw.reserve((size_t)h * (w * 3 + 1));
    for (int y = 0; y < h; ++y) {
        raw.push_back(0);
        raw.insert(raw.end(), rgb.begin() + (size_t)y * w * 3, rgb.begin() + (size_t)(y + 1) * w * 3);
    }
    // zlib stream made of "stored" deflate blocks (no compression needed)
    std::vector<uint8_t> z = {0x78, 0x01};
    size_t pos = 0;
    do {
        size_t n = std::min<size_t>(65535, raw.size() - pos);
        bool last = pos + n == raw.size();
        z.push_back(last ? 1 : 0);
        z.push_back(uint8_t(n & 0xFF)); z.push_back(uint8_t(n >> 8));
        z.push_back(uint8_t(~n & 0xFF)); z.push_back(uint8_t((~n >> 8) & 0xFF));
        z.insert(z.end(), raw.begin() + pos, raw.begin() + pos + n);
        pos += n;
    } while (pos < raw.size());
    uint32_t a = 1, b = 0;
    for (uint8_t c : raw) { a = (a + c) % 65521; b = (b + a) % 65521; }
    put_be32(z, (b << 16) | a);

    std::vector<uint8_t> png = {0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
    auto chunk = [&](const char* type, const std::vector<uint8_t>& data) {
        put_be32(png, (uint32_t)data.size());
        size_t start = png.size();
        png.insert(png.end(), type, type + 4);
        png.insert(png.end(), data.begin(), data.end());
        put_be32(png, crc32(png.data() + start, png.size() - start));
    };
    std::vector<uint8_t> ihdr;
    put_be32(ihdr, (uint32_t)w); put_be32(ihdr, (uint32_t)h);
    ihdr.insert(ihdr.end(), {8, 2, 0, 0, 0});  // 8-bit RGB
    chunk("IHDR", ihdr);
    chunk("IDAT", z);
    chunk("IEND", {});

    FILE* f = std::fopen(path.c_str(), "wb");
    if (!f) throw std::runtime_error("cannot write " + path);
    std::fwrite(png.data(), 1, png.size(), f);
    std::fclose(f);
}

// ---------------------------------------------------------------- colours --
struct RGB { double r, g, b; };

// Classic blue / white / gold gradient, cyclic.
inline RGB fractal_colour(float mu) {
    static const double pos[] = {0.0, 0.16, 0.42, 0.6425, 0.8575, 1.0};
    static const RGB col[] = {{0, 7, 100}, {32, 107, 203}, {237, 255, 255},
                              {255, 170, 0}, {0, 2, 0}, {0, 7, 100}};
    double t = std::fmod(std::sqrt((double)mu) * 0.11 + 0.15, 1.0);
    int i = 0;
    while (i < 4 && t > pos[i + 1]) ++i;
    double f = (t - pos[i]) / (pos[i + 1] - pos[i]);
    return {col[i].r + f * (col[i + 1].r - col[i].r), col[i].g + f * (col[i + 1].g - col[i].g),
            col[i].b + f * (col[i + 1].b - col[i].b)};
}

// Distinct colour per worker. Keep in sync with WORKER_COLOURS in tools/report.py.
inline RGB worker_colour(int id) {
    static const RGB pal[] = {
        {230, 25, 75},  {60, 180, 75},   {255, 225, 25}, {0, 130, 200},  {245, 130, 48},
        {145, 30, 180}, {70, 240, 240},  {240, 50, 230}, {210, 245, 60}, {250, 190, 212},
        {0, 128, 128},  {220, 190, 255}, {170, 110, 40}, {255, 250, 200}, {128, 0, 0},
        {170, 255, 195}, {128, 128, 0},  {255, 215, 180}, {0, 0, 128},   {128, 128, 128}};
    if (id < 0) return {40, 40, 40};
    return pal[id % 20];
}

inline RGB heat_colour(double t) {  // 0..1 -> black, red, orange, yellow, white
    t = std::clamp(t, 0.0, 1.0);
    static const RGB col[] = {{0, 0, 0}, {120, 0, 10}, {230, 60, 0}, {255, 200, 0}, {255, 255, 255}};
    double s = t * 4;
    int i = std::min(3, (int)s);
    double f = s - i;
    return {col[i].r + f * (col[i + 1].r - col[i].r), col[i].g + f * (col[i + 1].g - col[i].g),
            col[i].b + f * (col[i + 1].b - col[i].b)};
}

inline uint8_t to_byte(double v) { return (uint8_t)std::clamp(v + 0.5, 0.0, 255.0); }

// Writes the three images that make the project visible:
//   _fractal.png  the Mandelbrot render
//   _owner.png    each row tinted with the colour of the worker that computed it
//   _work.png     how many iterations each pixel cost (where the work is)
inline void write_images(const std::string& prefix, const View& v, const std::vector<float>& mu,
                         const RunResult& r) {
    const size_t n = (size_t)v.W * v.H;
    std::vector<uint8_t> frac(n * 3), own(n * 3), work(n * 3);
    const double log_max = std::log1p((double)v.max_iter);
    for (int y = 0; y < v.H; ++y) {
        RGB wc = worker_colour(r.rows[y].worker - r.first_id);
        for (int x = 0; x < v.W; ++x) {
            size_t i = (size_t)y * v.W + x;
            float m = mu[i];
            RGB c = m < 0 ? RGB{0, 0, 0} : fractal_colour(m);
            double lum = (0.30 * c.r + 0.59 * c.g + 0.11 * c.b) / 255.0;
            double k = m < 0 ? 0.20 : 0.35 + 0.65 * lum;
            double it = m < 0 ? v.max_iter : m;
            RGB h = heat_colour(std::log1p(it) / log_max);
            frac[3 * i] = to_byte(c.r); frac[3 * i + 1] = to_byte(c.g); frac[3 * i + 2] = to_byte(c.b);
            own[3 * i] = to_byte(wc.r * k); own[3 * i + 1] = to_byte(wc.g * k); own[3 * i + 2] = to_byte(wc.b * k);
            work[3 * i] = to_byte(h.r); work[3 * i + 1] = to_byte(h.g); work[3 * i + 2] = to_byte(h.b);
        }
    }
    write_png(prefix + "_fractal.png", v.W, v.H, frac);
    write_png(prefix + "_owner.png", v.W, v.H, own);
    write_png(prefix + "_work.png", v.W, v.H, work);
}

}  // namespace frac
