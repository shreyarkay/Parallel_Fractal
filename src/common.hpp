// common.hpp - shared code for the OpenMP and MPI fractal programs.
//
//   * command-line options, fractal types and named regions
//   * the fractal kernels (one image row at a time = one unit of work)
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

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#elif defined(__linux__)
#include <sched.h>
#endif

namespace frac {

// Logical CPU the calling thread is running on right now (-1 if unknown).
// Recorded per row so the dashboard can show which core did which work.
inline int current_cpu() {
#ifdef _WIN32
    return (int)GetCurrentProcessorNumber();
#elif defined(__linux__)
    return sched_getcpu();
#else
    return -1;
#endif
}

// --------------------------------------------------------------- fractals --
enum class Fractal { Mandelbrot, Julia, BurningShip, Tricorn, Multibrot3 };

struct FractalInfo {
    const char* name;
    Fractal type;
    double cx, cy, view_width;  // default view
    int default_iter;
    double degree;              // power of z, used for smooth colouring
};

static const FractalInfo FRACTALS[] = {
    {"mandelbrot",   Fractal::Mandelbrot,  -0.60,  0.00, 4.0, 1000, 2},
    {"julia",        Fractal::Julia,        0.00,  0.00, 3.4, 1000, 2},
    {"burning_ship", Fractal::BurningShip, -0.40,  0.60, 4.6,  600, 2},
    {"tricorn",      Fractal::Tricorn,     -0.30,  0.00, 6.6,  600, 2},
    {"multibrot3",   Fractal::Multibrot3,   0.00,  0.00, 4.8,  600, 3},
};

inline const FractalInfo* find_fractal(const std::string& name) {
    for (const FractalInfo& f : FRACTALS)
        if (name == f.name) return &f;
    return nullptr;
}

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
    std::string fractal = "mandelbrot";
    std::string region = "full";   // zoom presets (Mandelbrot only)
    double julia_re = -0.8, julia_im = 0.156;
    double cx = NAN, cy = NAN, view_width = NAN;  // optional custom view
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
        else if (k == "--fractal")  o.fractal = v;
        else if (k == "--julia-re") o.julia_re = std::stod(v);
        else if (k == "--julia-im") o.julia_im = std::stod(v);
        else if (k == "--cx")       o.cx = std::stod(v);
        else if (k == "--cy")       o.cy = std::stod(v);
        else if (k == "--view-width") o.view_width = std::stod(v);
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
    if (!find_fractal(o.fractal)) throw std::runtime_error("unknown fractal: " + o.fractal);
    if (o.fractal != "mandelbrot" && o.region != "full")
        throw std::runtime_error("--region presets apply to the mandelbrot fractal only");
    if (!std::isnan(o.view_width) && o.view_width <= 0) throw std::runtime_error("--view-width must be > 0");
    return o;
}

inline const char* common_usage() {
    return
        "  --width W --height H     image size in pixels (default 1920x1080)\n"
        "  --fractal NAME           mandelbrot | julia | burning_ship | tricorn | multibrot3\n"
        "  --region NAME            mandelbrot zoom: full | seahorse | elephant | spiral\n"
        "  --julia-re X --julia-im Y  Julia constant c (default -0.8 + 0.156i)\n"
        "  --cx X --cy Y --view-width W  custom view (centre and width)\n"
        "  --max-iter N             iteration limit (default depends on region)\n"
        "  --chunk C                rows per work unit (0 = strategy default)\n"
        "  --repeat R               timed repetitions; one JSON line per run\n"
        "  --warmup N               untimed runs before timing (default 0)\n"
        "  --image PREFIX           write PREFIX_fractal.png, PREFIX_owner.png, PREFIX_work.png\n"
        "  --log FILE.csv           write per-row timeline (row,worker,start,end,iters,cpu)\n";
}

// ------------------------------------------------------------------- view --
struct View {
    int W, H, max_iter;
    double x0, y_top, dx, dy;
    Fractal fractal;
    std::string fractal_name, region;
    double julia_re, julia_im, degree;
};

inline View make_view(const Options& o) {
    const FractalInfo* f = find_fractal(o.fractal);
    double cx = f->cx, cy = f->cy, width = f->view_width;
    int iters = f->default_iter;
    if (f->type == Fractal::Mandelbrot) {
        const Region* r = find_region(o.region);
        cx = r->cx; cy = r->cy; width = r->view_width; iters = r->default_iter;
    }
    if (!std::isnan(o.cx)) cx = o.cx;
    if (!std::isnan(o.cy)) cy = o.cy;
    if (!std::isnan(o.view_width)) width = o.view_width;

    View v;
    v.W = o.width; v.H = o.height;
    v.max_iter = o.max_iter > 0 ? o.max_iter : iters;
    double view_h = width * o.height / o.width;
    v.x0 = cx - width / 2;
    v.y_top = cy + view_h / 2;
    v.dx = width / o.width;
    v.dy = view_h / o.height;
    v.fractal = f->type;
    v.fractal_name = f->name;
    v.region = o.region;
    v.julia_re = o.julia_re; v.julia_im = o.julia_im;
    v.degree = f->degree;
    return v;
}

// ----------------------------------------------------------------- kernel --
// One row of fractal F. The fractal type is a template parameter, so the
// compiler generates a separate tight loop for each type (no branch per pixel).
template <Fractal F>
inline uint64_t row_kernel(const View& v, int y, float* mu) {
    double im = v.y_top - (y + 0.5) * v.dy;
    if (F == Fractal::BurningShip) im = -im;  // show the ship upright
    const double inv_log_degree = 1.0 / std::log(v.degree);
    uint64_t work = 0;
    for (int x = 0; x < v.W; ++x) {
        const double re = v.x0 + (x + 0.5) * v.dx;
        double zr, zi, cr, ci;
        if (F == Fractal::Julia) { zr = re; zi = im; cr = v.julia_re; ci = v.julia_im; }
        else                     { zr = 0;  zi = 0;  cr = re;         ci = im; }
        double zr2 = zr * zr, zi2 = zi * zi;
        int n = 0;
        while (n < v.max_iter && zr2 + zi2 <= 256.0) {
            if (F == Fractal::Multibrot3) {          // z^3 + c
                double nr = zr * (zr2 - 3.0 * zi2) + cr;
                zi = zi * (3.0 * zr2 - zi2) + ci;
                zr = nr;
            } else {
                if (F == Fractal::BurningShip)   zi = 2.0 * std::fabs(zr * zi) + ci;  // (|Re z| + i|Im z|)^2 + c
                else if (F == Fractal::Tricorn)  zi = -2.0 * zr * zi + ci;            // conj(z)^2 + c
                else                             zi = 2.0 * zr * zi + ci;             // z^2 + c
                zr = zr2 - zi2 + cr;
            }
            zr2 = zr * zr;
            zi2 = zi * zi;
            ++n;
        }
        work += (uint64_t)n;
        if (n >= v.max_iter) {
            mu[x] = -1.0f;
        } else {
            double log_zn = 0.5 * std::log(zr2 + zi2);
            double m = n + 1 - std::log(log_zn) * inv_log_degree;
            mu[x] = (float)std::max(m, 0.0);
        }
    }
    return work;
}

// Computes one image row. mu[x] receives a smooth escape value (or -1 for
// points inside the set). Returns the number of iterations performed, i.e.
// the amount of work this row cost. No cardioid/bulb shortcut on purpose:
// it would hide exactly the load imbalance this project studies.
inline uint64_t compute_row(const View& v, int y, float* mu) {
    switch (v.fractal) {
        case Fractal::Julia:       return row_kernel<Fractal::Julia>(v, y, mu);
        case Fractal::BurningShip: return row_kernel<Fractal::BurningShip>(v, y, mu);
        case Fractal::Tricorn:     return row_kernel<Fractal::Tricorn>(v, y, mu);
        case Fractal::Multibrot3:  return row_kernel<Fractal::Multibrot3>(v, y, mu);
        default:                   return row_kernel<Fractal::Mandelbrot>(v, y, mu);
    }
}

// ---------------------------------------------------------------- records --
struct RowRecord {
    int worker = -1;
    double start = 0, end = 0;  // seconds since the run started
    uint64_t iters = 0;
    int cpu = -1;               // logical CPU the row started on
};

struct RunResult {
    double wall = 0;
    int workers = 1;      // number of workers that compute rows
    int first_id = 0;     // id of the first worker (MPI master-worker: 1)
    long long steals = 0;
    unsigned long long reduced_iters = 0;  // total from an OpenMP reduction (0 = not used)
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
                "\"width\":%d,\"height\":%d,\"max_iter\":%d,\"fractal\":\"%s\",\"region\":\"%s\","
                "\"repeat\":%d,\"wall\":%.6f,\"imbalance\":%.4f,\"work_imbalance\":%.4f,"
                "\"utilization\":%.4f,\"steals\":%lld,\"total_iters\":%.0f,\"reduced_iters\":%llu",
                program, strategy.c_str(), r.workers, chunk, v.W, v.H, v.max_iter,
                v.fractal_name.c_str(), v.region.c_str(), rep, r.wall,
                avg_busy > 0 ? max_busy / avg_busy : 1.0,
                avg_work > 0 ? max_work / avg_work : 1.0,
                r.wall > 0 ? avg_busy / r.wall : 0.0, r.steals, sum_work, r.reduced_iters);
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
    std::fprintf(f, "row,worker,start,end,iters,cpu\n");
    for (size_t y = 0; y < r.rows.size(); ++y) {
        const RowRecord& rec = r.rows[y];
        std::fprintf(f, "%zu,%d,%.7f,%.7f,%llu,%d\n", y, rec.worker - r.first_id, rec.start,
                     rec.end, (unsigned long long)rec.iters, rec.cpu);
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

inline RGB lerp(const RGB& a, const RGB& b, double f) {
    return {a.r + f * (b.r - a.r), a.g + f * (b.g - a.g), a.b + f * (b.b - a.b)};
}

// Interior of the set: soft ink rather than pure black.
static const RGB INSIDE_COLOUR = {46, 62, 68};

// Soft "sea glass" gradient, cyclic: paper white, sage, slate teal, butter, peach.
inline RGB fractal_colour(float mu) {
    static const double pos[] = {0.0, 0.22, 0.45, 0.62, 0.80, 1.0};
    static const RGB col[] = {{246, 245, 240}, {176, 214, 204}, {84, 150, 144},
                              {58, 84, 92},    {232, 196, 132}, {246, 245, 240}};
    double t = std::fmod(std::sqrt((double)mu) * 0.09, 1.0);
    int i = 0;
    while (i < 4 && t > pos[i + 1]) ++i;
    return lerp(col[i], col[i + 1], (t - pos[i]) / (pos[i + 1] - pos[i]));
}

// Muted, distinguishable colour per worker. Keep in sync with dashboard/app.js
// and WORKER_COLOURS in tools/report.py.
inline RGB worker_colour(int id) {
    static const RGB pal[] = {
        {106, 174, 162}, {236, 201, 120}, {234, 165, 140}, {143, 182, 220}, {180, 171, 216},
        {150, 200, 160}, {226, 160, 184}, {200, 182, 140}, {118, 160, 190}, {222, 180, 110},
        {168, 198, 120}, {150, 140, 198}, {112, 190, 196}, {232, 186, 160}, {160, 170, 180},
        {196, 214, 168}, {130, 186, 150}, {214, 150, 140}, {170, 200, 222}, {205, 180, 214}};
    if (id < 0) return {200, 200, 200};
    return pal[id % 20];
}

inline RGB heat_colour(double t) {  // cost: 0 = cheap (cream) .. 1 = expensive (umber)
    t = std::clamp(t, 0.0, 1.0);
    static const RGB col[] = {{246, 242, 232}, {228, 198, 140}, {196, 118, 78}, {92, 52, 40}};
    double s = t * 3;
    int i = std::min(2, (int)s);
    return lerp(col[i], col[i + 1], s - i);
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
            RGB c = m < 0 ? INSIDE_COLOUR : fractal_colour(m);
            double lum = (0.30 * c.r + 0.59 * c.g + 0.11 * c.b) / 255.0;
            double k = m < 0 ? 0.55 : 0.72 + 0.28 * lum;  // soft shading keeps the thread colour clear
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
