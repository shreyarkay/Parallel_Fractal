"""Local web dashboard for the parallel fractal engine.

    python tools/hpc.py dashboard        (or: run.bat dashboard)

Serves dashboard/ on http://127.0.0.1:8050 and runs build/fractal_omp as background
jobs. Only the Python standard library is used for the server; charts use Plotly.js,
which ships with the `plotly` pip package.
"""
import csv
import json
import os
import shutil
import struct
import subprocess
import sys
import threading
import time
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hpc  # noqa: E402

ROOT = hpc.ROOT
STATIC = ROOT / "dashboard"
RUNS = hpc.RESULTS / "dashboard"
MAX_KEPT_RUNS = 30

FRACTALS = {
    "mandelbrot": "Mandelbrot  z² + c",
    "julia": "Julia  z² + c, fixed c",
    "burning_ship": "Burning Ship  (|Re z| + i|Im z|)² + c",
    "tricorn": "Tricorn  conj(z)² + c",
    "multibrot3": "Multibrot  z³ + c",
}
REGIONS = ["full", "seahorse", "elephant", "spiral"]
STRATEGIES = {
    "static": "Rows split into equal contiguous blocks before the loop starts: schedule(static).",
    "cyclic": "Rows dealt round-robin before the loop starts: schedule(static, 1).",
    "dynamic": "A free thread takes the next chunk of rows at run time: schedule(dynamic, chunk).",
    "guided": "Like dynamic, but chunks start large and shrink: schedule(guided).",
    "queue": "Hand-written central work queue: threads advance a shared counter with #pragma omp atomic capture.",
    "steal": "Hand-written work stealing: each thread owns a block; an idle thread locks a victim (omp_lock_t) and takes half its rows.",
}
RESOLUTIONS = {"640x360": (640, 360), "1280x720": (1280, 720), "1920x1080": (1920, 1080)}

JOBS = {}
ENGINE_LOCK = threading.Lock()  # one engine run at a time, so timings do not interfere
SERIAL_CACHE = {}


# ------------------------------------------------------------- CPU topology --
def cpu_topology():
    """Physical cores and, on hybrid CPUs, which logical CPUs are P- or E-cores."""
    logical = os.cpu_count() or 1
    kinds = {}
    physical = None
    try:
        if hpc.IS_WIN:
            import ctypes
            from ctypes import wintypes
            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            size = wintypes.DWORD(0)
            k32.GetLogicalProcessorInformationEx(0, None, ctypes.byref(size))
            buf = ctypes.create_string_buffer(size.value)
            if k32.GetLogicalProcessorInformationEx(0, buf, ctypes.byref(size)):
                raw, off, cores = buf.raw, 0, []
                while off < size.value:
                    rel, sz = struct.unpack_from("<II", raw, off)
                    if rel == 0:  # RelationProcessorCore
                        eff = raw[off + 9]
                        groups = struct.unpack_from("<H", raw, off + 30)[0]
                        cpus = []
                        for g in range(groups):
                            mask, group = struct.unpack_from("<QH", raw, off + 32 + 16 * g)
                            cpus += [group * 64 + b for b in range(64) if mask >> b & 1]
                        cores.append((eff, cpus))
                    off += sz
                physical = len(cores)
                effs = {e for e, _ in cores}
                for e, cpus in cores:
                    for c in cpus:
                        kinds[c] = ("P" if e == max(effs) else "E") if len(effs) > 1 else "core"
        elif Path("/sys/devices/system/cpu").exists():
            def parse(s):
                out = []
                for part in s.strip().split(","):
                    if "-" in part:
                        a, b = part.split("-")
                        out += range(int(a), int(b) + 1)
                    elif part:
                        out.append(int(part))
                return out
            p, e = Path("/sys/devices/cpu_core/cpus"), Path("/sys/devices/cpu_atom/cpus")
            if p.exists() and e.exists():
                kinds.update({c: "P" for c in parse(p.read_text())})
                kinds.update({c: "E" for c in parse(e.read_text())})
            ids = set()
            for d in Path("/sys/devices/system/cpu").glob("cpu[0-9]*"):
                t = d / "topology"
                if (t / "core_id").exists():
                    ids.add(((t / "physical_package_id").read_text().strip(), (t / "core_id").read_text().strip()))
            physical = len(ids) or None
    except Exception:
        pass
    pc = sum(1 for k in kinds.values() if k == "P")
    ec = sum(1 for k in kinds.values() if k == "E")
    return dict(name=hpc.cpu_name(), logical=logical, physical=physical, kinds=kinds,
                p_logical=pc, e_logical=ec, hybrid=bool(pc and ec))


# ------------------------------------------------------------------ engine --
def clean_config(c):
    fractal = c.get("fractal", "mandelbrot")
    if fractal not in FRACTALS:
        raise ValueError("unknown fractal")
    res = c.get("resolution", "1280x720")
    if res not in RESOLUTIONS:
        raise ValueError("unknown resolution")
    strategy = c.get("strategy", "dynamic")
    if strategy not in STRATEGIES and strategy != "serial":
        raise ValueError("unknown strategy")
    region = c.get("region", "full") if fractal == "mandelbrot" else "full"
    if region not in REGIONS:
        raise ValueError("unknown region")
    clamp = lambda v, lo, hi: max(lo, min(hi, v))  # noqa: E731
    out = dict(fractal=fractal, resolution=res, region=region, strategy=strategy,
               threads=clamp(int(c.get("threads", os.cpu_count())), 1, 256),
               chunk=clamp(int(c.get("chunk", 0)), 0, 4096),
               max_iter=clamp(int(c.get("max_iter", 0)), 0, 50000),
               julia_re=clamp(float(c.get("julia_re", -0.8)), -2, 2),
               julia_im=clamp(float(c.get("julia_im", 0.156)), -2, 2))
    return out


def view_args(c):
    w, h = RESOLUTIONS[c["resolution"]]
    args = ["--fractal", c["fractal"], "--region", c["region"], "--width", w, "--height", h,
            "--max-iter", c["max_iter"]]
    if c["fractal"] == "julia":
        args += ["--julia-re", c["julia_re"], "--julia-im", c["julia_im"]]
    return [str(a) for a in args]


def run_engine(args):
    r = subprocess.run([str(hpc.OMP_BIN), *map(str, args)], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr.strip() or f"engine exited with {r.returncode}")
    runs = [json.loads(l) for l in r.stdout.splitlines() if l.startswith("{")]
    if not runs:
        raise RuntimeError("engine produced no output")
    runs.sort(key=lambda d: d["wall"])
    return runs[len(runs) // 2]


def slim(rec):
    keys = ("strategy", "workers", "chunk", "wall", "imbalance", "work_imbalance", "utilization",
            "steals", "busy", "work", "rows")
    return {k: rec[k] for k in keys}


def prune_runs():
    if not RUNS.exists():
        return
    dirs = sorted((d for d in RUNS.iterdir() if d.is_dir()), key=lambda d: d.stat().st_mtime)
    for d in dirs[:-MAX_KEPT_RUNS]:
        shutil.rmtree(d, ignore_errors=True)


def job_render(job, c):
    RUNS.mkdir(parents=True, exist_ok=True)
    prune_runs()
    d = RUNS / job.id
    d.mkdir()
    job.message = f"Running {c['strategy']} on {c['threads']} threads"
    rec = run_engine([*view_args(c), "--strategy", c["strategy"], "--threads", c["threads"],
                      "--chunk", c["chunk"], "--warmup", 1, "--image", d / "img", "--log", d / "rows.csv"])
    job.progress = 0.5
    key = json.dumps(view_args(c))
    if key not in SERIAL_CACHE:
        job.message = "Measuring the serial baseline (1 thread)"
        SERIAL_CACHE[key] = run_engine([*view_args(c), "--strategy", "serial"])["wall"]
    job.progress = 0.9
    job.message = "Preparing images"
    try:
        from PIL import Image
        for k in ("fractal", "owner", "work"):
            p = d / f"img_{k}.png"
            with Image.open(p) as im:
                im.load()
                im.save(p, compress_level=1)
    except ImportError:
        pass
    cols = {k: [] for k in ("worker", "start", "end", "iters", "cpu")}
    with open(d / "rows.csv") as f:
        for r in csv.DictReader(f):
            cols["worker"].append(int(r["worker"]))
            cols["start"].append(float(r["start"]))
            cols["end"].append(float(r["end"]))
            cols["iters"].append(int(r["iters"]))
            cols["cpu"].append(int(r.get("cpu", -1)))
    job.result = dict(run_id=job.id, config=c, summary=rec, serial=SERIAL_CACHE[key], rows=cols,
                      images={k: f"/runs/{job.id}/img_{k}.png" for k in ("fractal", "owner", "work")})


def job_compare(job, c):
    tmax = c["threads"]
    counts, t = [], 1
    while t < tmax:
        counts.append(t)
        t *= 2
    counts.append(tmax)
    chunks = [1, 2, 4, 8, 16, 32, 64, 128]
    strategies = list(STRATEGIES)
    total = 1 + len(strategies) * len(counts) + len(chunks)
    done = 0
    base = view_args(c)

    def step(msg):
        nonlocal done
        done += 1
        job.progress = done / total
        job.message = msg

    job.message = "Serial baseline"
    serial = run_engine([*base, "--strategy", "serial", "--repeat", 3, "--warmup", 1])
    job.extra["serial"] = serial["wall"]
    step("Serial baseline done")
    for s in strategies:
        for n in counts:
            rec = run_engine([*base, "--strategy", s, "--threads", n, "--repeat", 3, "--warmup", 1])
            job.partial.append(dict(slim(rec), experiment="scaling"))
            step(f"{s} on {n} threads")
    for ch in chunks:
        rec = run_engine([*base, "--strategy", "dynamic", "--threads", tmax, "--chunk", ch, "--repeat", 3,
                          "--warmup", 1])
        job.partial.append(dict(slim(rec), experiment="chunk"))
        step(f"dynamic, chunk {ch}")
    job.result = dict(config=c, serial=serial["wall"], runs=job.partial, counts=counts)


# --------------------------------------------------------------------- jobs --
class Job:
    def __init__(self, kind):
        self.id = uuid.uuid4().hex[:10]
        self.kind = kind
        self.status = "queued"
        self.progress = 0.0
        self.message = "Waiting for the engine"
        self.partial = []
        self.extra = {}
        self.result = None
        self.error = None
        self.started = time.time()

    def to_dict(self):
        return dict(id=self.id, kind=self.kind, status=self.status, progress=self.progress,
                    message=self.message, partial=self.partial, extra=self.extra, result=self.result,
                    error=self.error, elapsed=time.time() - self.started)


def start_job(kind, fn, cfg):
    job = Job(kind)
    JOBS[job.id] = job

    def worker():
        with ENGINE_LOCK:
            job.status = "running"
            try:
                fn(job, cfg)
                job.status, job.progress = "done", 1.0
            except Exception as e:  # reported to the browser
                job.status, job.error = "error", str(e)

    threading.Thread(target=worker, daemon=True).start()
    return job


# ------------------------------------------------------------------- server --
TOPOLOGY = None


def plotly_js():
    try:
        import plotly
        p = Path(plotly.__file__).parent / "package_data" / "plotly.min.js"
        return p if p.exists() else None
    except ImportError:
        return None


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="application/json", cache=False):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "max-age=3600" if cache else "no-store")
        self.end_headers()
        self.wfile.write(body)

    def file(self, path, cache=False):
        types = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                 ".css": "text/css; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml"}
        if not path or not path.is_file():
            return self.send(404, {"error": "not found"})
        self.send(200, path.read_bytes(), types.get(path.suffix, "application/octet-stream"), cache)

    def do_GET(self):
        p = urlparse(self.path).path
        if p == "/":
            return self.file(STATIC / "index.html")
        if p.startswith("/assets/"):
            name = p[len("/assets/"):]
            if "/" in name or ".." in name:
                return self.send(404, {"error": "not found"})
            return self.file(STATIC / name)
        if p == "/vendor/plotly.min.js":
            return self.file(plotly_js(), cache=True)
        if p.startswith("/runs/"):
            parts = p.split("/")
            if len(parts) == 4 and parts[2].isalnum() and parts[3].replace("_", "").replace(".", "").isalnum():
                return self.file(RUNS / parts[2] / parts[3])
            return self.send(404, {"error": "not found"})
        if p == "/api/info":
            return self.send(200, dict(cpu=TOPOLOGY, fractals=FRACTALS, regions=REGIONS, strategies=STRATEGIES,
                                       resolutions=list(RESOLUTIONS)))
        if p.startswith("/api/job/"):
            job = JOBS.get(p.rsplit("/", 1)[-1])
            return self.send(200, job.to_dict()) if job else self.send(404, {"error": "unknown job"})
        self.send(404, {"error": "not found"})

    def do_POST(self):
        p = urlparse(self.path).path
        try:
            n = int(self.headers.get("Content-Length", 0))
            cfg = clean_config(json.loads(self.rfile.read(n) or b"{}"))
        except (ValueError, TypeError) as e:
            return self.send(400, {"error": str(e)})
        if p == "/api/render":
            return self.send(200, start_job("render", job_render, cfg).to_dict())
        if p == "/api/compare":
            return self.send(200, start_job("compare", job_compare, cfg).to_dict())
        self.send(404, {"error": "not found"})


def serve(port=8050, open_browser=True):
    global TOPOLOGY
    hpc.build(SimpleNamespace(force=False, no_mpi=True))  # recompiles only if sources changed
    if not plotly_js():
        hpc.die("plotly is not installed. Run setup again or: pip install -r requirements.txt")
    TOPOLOGY = cpu_topology()
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    url = f"http://127.0.0.1:{port}/"
    hpc.say(f"Dashboard running at {url}  (Ctrl+C to stop)")
    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        hpc.say("\nstopped")


if __name__ == "__main__":
    serve(open_browser="--no-open" not in sys.argv)
