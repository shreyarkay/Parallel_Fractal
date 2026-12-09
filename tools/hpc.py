#!/usr/bin/env python3
"""Single entry point for the project.

    python tools/hpc.py check            show what was found (compiler, MPI, CPU)
    python tools/hpc.py build            compile the C++ programs into build/
    python tools/hpc.py render           fractal + ownership images (static vs dynamic ...)
    python tools/hpc.py bench            timing sweep -> results/bench.json, summary.csv
    python tools/hpc.py report           graphs, animation and results/report.html
    python tools/hpc.py all              everything above, then open the report
    python tools/hpc.py dashboard        interactive dashboard in the browser
    python tools/hpc.py docs             copy key results to docs/images (used by README)
    python tools/hpc.py clean            delete build/ and results/

Options: --preset quick|standard|large, --threads N, --no-mpi, --no-open
"""
import argparse
import csv
import json
import os
import platform
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import webbrowser
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
BUILD = ROOT / "build"
RESULTS = ROOT / "results"
IMAGES = RESULTS / "images"
LOGS = RESULTS / "logs"
IS_WIN = os.name == "nt"
EXE = ".exe" if IS_WIN else ""
OMP_BIN = BUILD / f"fractal_omp{EXE}"
MPI_BIN = BUILD / f"fractal_mpi{EXE}"

PRESETS = {
    "quick":    dict(width=960,  height=540,  max_iter=800,  repeat=2),
    "standard": dict(width=1920, height=1080, max_iter=1500, repeat=3),
    "large":    dict(width=3840, height=2160, max_iter=3000, repeat=3),
}
OMP_STRATEGIES = ["static", "cyclic", "dynamic", "guided", "queue", "steal"]
MPI_STRATEGIES = ["static", "cyclic", "dynamic"]
SHOWCASE = ["static", "cyclic", "dynamic", "steal"]
CHUNKS = [1, 2, 4, 8, 16, 32, 64, 128]
GALLERY = ["full", "seahorse", "elephant", "spiral"]


def say(msg=""):
    print(msg, flush=True)


def die(msg):
    say(f"\nERROR: {msg}")
    sys.exit(1)


# --------------------------------------------------------------- discovery --
def cpu_name():
    try:
        if IS_WIN:
            import winreg
            k = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0")
            return winreg.QueryValueEx(k, "ProcessorNameString")[0].strip()
        if sys.platform == "darwin":
            return subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"],
                                  capture_output=True, text=True).stdout.strip()
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except Exception:
        pass
    return platform.processor() or "unknown CPU"


def _works(cxx):
    """True if `cxx` can compile and link an OpenMP program."""
    code = "#include <omp.h>\nint main(){int n=0;\n#pragma omp parallel\n{n=omp_get_num_threads();}\nreturn n>0?0:1;}\n"
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "t.cpp"
        src.write_text(code)
        try:
            r = subprocess.run([cxx, "-fopenmp", str(src), "-o", str(Path(d) / f"t{EXE}")],
                               capture_output=True, text=True, timeout=120)
            return r.returncode == 0
        except (OSError, subprocess.TimeoutExpired):
            return False


def find_cxx():
    cands = []
    if os.environ.get("CXX"):
        cands.append(os.environ["CXX"])
    if IS_WIN:
        cands += [str(ROOT / ".tools" / "mingw64" / "bin" / "g++.exe"), "g++",
                  r"C:\msys64\ucrt64\bin\g++.exe", r"C:\msys64\mingw64\bin\g++.exe"]
    else:
        cands += ["g++"] + [f"g++-{v}" for v in range(16, 8, -1)]  # macOS: Homebrew g++-NN
    seen = set()
    for c in cands:
        path = shutil.which(c) or (c if Path(c).is_file() else None)
        if path and path not in seen:
            seen.add(path)
            if _works(path):
                return path
    return None


def find_mpi(cxx):
    """Returns dict(cmd=[compiler + flags], libs=[...], mpiexec=path, openmpi=bool) or None."""
    if IS_WIN:
        inc = Path(os.environ.get("MSMPI_INC") or r"C:\Program Files (x86)\Microsoft SDKs\MPI\Include")
        lib = Path(os.environ.get("MSMPI_LIB64") or r"C:\Program Files (x86)\Microsoft SDKs\MPI\Lib\x64")
        mbin = Path(os.environ.get("MSMPI_BIN") or r"C:\Program Files\Microsoft MPI\Bin")
        mpiexec = shutil.which("mpiexec") or (str(mbin / "mpiexec.exe") if (mbin / "mpiexec.exe").exists() else None)
        if cxx and mpiexec and (inc / "mpi.h").exists() and (lib / "msmpi.lib").exists():
            return dict(cmd=[cxx, f"-I{inc}"], libs=[str(lib / "msmpi.lib")], mpiexec=mpiexec, openmpi=False)
        return None
    mpicxx = shutil.which("mpicxx") or shutil.which("mpic++")
    mpiexec = shutil.which("mpiexec") or shutil.which("mpirun")
    if not (mpicxx and mpiexec):
        return None
    ver = subprocess.run([mpiexec, "--version"], capture_output=True, text=True).stdout
    return dict(cmd=[mpicxx], libs=[], mpiexec=mpiexec, openmpi="Open MPI" in ver or "OpenRTE" in ver)


def mpi_launch(mpi, n):
    cmd = [mpi["mpiexec"], "-n", str(n)]
    if mpi["openmpi"]:
        cmd += ["--oversubscribe"]
        if hasattr(os, "geteuid") and os.geteuid() == 0:  # e.g. Google Colab runs as root
            cmd += ["--allow-run-as-root"]
    return cmd


# ------------------------------------------------------------------- build --
def build(args):
    cxx = find_cxx()
    if not cxx:
        die("no C++ compiler with OpenMP found. Run the setup script (setup.bat / setup.sh) first.")
    BUILD.mkdir(exist_ok=True)
    flags = ["-O2", "-std=c++17", "-Wall"]
    static = ["-static"] if IS_WIN else []  # Windows: no DLLs needed next to the .exe
    sources = list(SRC.glob("*.cpp")) + list(SRC.glob("*.hpp"))
    newest = max(p.stat().st_mtime for p in sources)

    def stale(exe):
        return getattr(args, "force", False) or not exe.exists() or exe.stat().st_mtime < newest

    if stale(OMP_BIN):
        say(f"compiling {OMP_BIN.name} with {cxx}")
        cmd = [cxx, *flags, "-fopenmp", str(SRC / "fractal_omp.cpp"), "-o", str(OMP_BIN), *static]
        r = subprocess.run(cmd)
        if r.returncode:
            die("OpenMP build failed:\n  " + " ".join(cmd))
    say(f"  OK  {OMP_BIN.relative_to(ROOT)}")

    mpi = None if getattr(args, "no_mpi", False) else find_mpi(cxx)
    if mpi:
        if stale(MPI_BIN):
            say(f"compiling {MPI_BIN.name}")
            cmd = [*mpi["cmd"], *flags, str(SRC / "fractal_mpi.cpp"), "-o", str(MPI_BIN), *mpi["libs"], *static]
            r = subprocess.run(cmd)
            if r.returncode:
                say("  WARNING: MPI build failed, continuing with OpenMP only:\n  " + " ".join(cmd))
                return
        say(f"  OK  {MPI_BIN.relative_to(ROOT)}")
    else:
        say("  --  MPI not found: skipping fractal_mpi (optional, see README)")


def check(args):
    say(f"CPU      : {cpu_name()}  ({os.cpu_count()} hardware threads)")
    say(f"OS       : {platform.platform()}")
    say(f"Python   : {sys.version.split()[0]}  ({sys.executable})")
    cxx = find_cxx()
    say(f"Compiler : {cxx or 'NOT FOUND (required)'}")
    mpi = find_mpi(cxx)
    say(f"MPI      : {mpi['mpiexec'] if mpi else 'not found (optional)'}")
    missing = []
    for mod in ("numpy", "matplotlib", "PIL"):
        try:
            __import__(mod)
        except ImportError:
            missing.append(mod)
    say(f"Packages : {'OK' if not missing else 'missing ' + ', '.join(missing) + ' (pip install -r requirements.txt)'}")
    say(f"Built    : omp={'yes' if OMP_BIN.exists() else 'no'}  mpi={'yes' if MPI_BIN.exists() else 'no'}")
    if not cxx:
        sys.exit(1)


# --------------------------------------------------------------------- run --
def ensure_built(args):
    if not OMP_BIN.exists():
        build(args)


def run_prog(cmd):
    r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True)
    if r.returncode:
        die(f"command failed ({r.returncode}): {' '.join(map(str, cmd))}\n{r.stderr}")
    runs = [json.loads(l) for l in r.stdout.splitlines() if l.startswith("{")]
    if not runs:
        die(f"no output from: {' '.join(map(str, cmd))}\n{r.stderr}")
    runs.sort(key=lambda d: d["wall"])
    rec = dict(runs[len(runs) // 2])  # median run
    rec["walls"] = [d["wall"] for d in runs]
    return rec


def size_args(p, region="full", max_iter=None):
    return ["--width", p["width"], "--height", p["height"], "--region", region,
            "--max-iter", p["max_iter"] if max_iter is None else max_iter]


def omp(p, strategy, threads, chunk=0, repeat=None, image=None, log=None, region="full", max_iter=None):
    cmd = [OMP_BIN, "--strategy", strategy, "--threads", threads, "--chunk", chunk,
           "--repeat", repeat or p["repeat"], "--warmup", 0 if repeat == 1 else 1,
           *size_args(p, region, max_iter)]
    if image:
        cmd += ["--image", image]
    if log:
        cmd += ["--log", log]
    return run_prog(cmd)


def mpi_run(mpi, p, strategy, procs, image=None, log=None):
    cmd = [*mpi_launch(mpi, procs), MPI_BIN, "--strategy", strategy, "--repeat", p["repeat"],
           "--warmup", 0 if p["repeat"] == 1 else 1, *size_args(p)]
    if image:
        cmd += ["--image", image]
    if log:
        cmd += ["--log", log]
    return run_prog(cmd)


def thread_counts(max_t):
    ts, t = [], 1
    while t < max_t:
        ts.append(t)
        t *= 2
    return ts + [max_t]


def compress_pngs():
    """The C++ writer stores PNGs uncompressed; shrink them for sharing."""
    try:
        from PIL import Image
    except ImportError:
        return
    for f in IMAGES.glob("*.png"):
        with Image.open(f) as im:
            im.load()
            im.save(f, optimize=True)


def render(args, p, threads):
    ensure_built(args)
    IMAGES.mkdir(parents=True, exist_ok=True)
    LOGS.mkdir(parents=True, exist_ok=True)
    say(f"\n== Rendering images ({p['width']}x{p['height']}, {threads} threads)")
    for s in SHOWCASE:
        rec = omp(p, s, threads, repeat=1, image=IMAGES / s, log=LOGS / f"{s}.csv")
        say(f"  {s:8s} {rec['wall']:7.3f}s  imbalance {rec['imbalance']:.2f}  -> images/{s}_owner.png")
    for region in GALLERY:
        omp(p, "dynamic", threads, repeat=1, image=IMAGES / f"gallery_{region}", region=region, max_iter=0)
        for extra in ("owner", "work"):
            (IMAGES / f"gallery_{region}_{extra}.png").unlink(missing_ok=True)
        say(f"  gallery  {region}")
    mpi = find_mpi(find_cxx()) if MPI_BIN.exists() and not args.no_mpi else None
    if mpi:
        procs = min(os.cpu_count(), 8)
        for s in MPI_STRATEGIES:
            omp_like = dict(p, repeat=1)
            mpi_run(mpi, omp_like, s, procs, image=IMAGES / f"mpi_{s}", log=LOGS / f"mpi_{s}.csv")
            for extra in ("fractal", "work"):
                (IMAGES / f"mpi_{s}_{extra}.png").unlink(missing_ok=True)
            say(f"  mpi {s:8s} ({procs} processes)")
    compress_pngs()


def bench(args, p, threads):
    ensure_built(args)
    RESULTS.mkdir(exist_ok=True)
    recs = []
    t_start = time.time()

    def add(kind, rec):
        rec["experiment"] = kind
        recs.append(rec)
        return rec

    say(f"\n== Benchmark ({p['width']}x{p['height']}, max_iter {p['max_iter']}, median of {p['repeat']})")
    serial = add("scaling", omp(p, "serial", 1))
    say(f"  serial              {serial['wall']:7.3f}s")
    for s in OMP_STRATEGIES:
        for t in thread_counts(threads):
            r = add("scaling", omp(p, s, t))
            say(f"  {s:8s} {t:3d} thr    {r['wall']:7.3f}s  speedup {serial['wall'] / r['wall']:5.2f}x"
                f"  imbalance {r['imbalance']:.2f}")
    say("  chunk-size sweep (dynamic)")
    for c in CHUNKS:
        r = add("chunk", omp(p, "dynamic", threads, chunk=c))
        say(f"  dynamic chunk {c:4d}  {r['wall']:7.3f}s  imbalance {r['imbalance']:.2f}")

    mpi = find_mpi(find_cxx()) if MPI_BIN.exists() and not args.no_mpi else None
    if mpi:
        say("  MPI")
        for s in MPI_STRATEGIES:
            for n in [n for n in thread_counts(min(threads, 16)) if n >= 2]:
                r = add("mpi", mpi_run(mpi, p, s, n))
                say(f"  mpi {s:8s} {n:3d} proc   {r['wall']:7.3f}s  speedup {serial['wall'] / r['wall']:5.2f}x"
                    f"  imbalance {r['imbalance']:.2f}")

    meta = dict(cpu=cpu_name(), hw_threads=os.cpu_count(), os=platform.platform(),
                date=datetime.now().isoformat(timespec="seconds"), preset=args.preset, threads=threads,
                serial_wall=serial["wall"], **p)
    (RESULTS / "bench.json").write_text(json.dumps(dict(meta=meta, runs=recs), indent=1))
    with open(RESULTS / "summary.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["experiment", "program", "strategy", "workers", "chunk", "wall_s", "speedup",
                    "efficiency", "imbalance", "utilization", "steals"])
        for r in recs:
            sp = serial["wall"] / r["wall"]
            w.writerow([r["experiment"], r["program"], r["strategy"], r["workers"], r["chunk"],
                        f"{r['wall']:.4f}", f"{sp:.3f}", f"{sp / r['workers']:.3f}",
                        f"{r['imbalance']:.3f}", f"{r['utilization']:.3f}", r["steals"]])
    say(f"  done in {time.time() - t_start:.0f}s -> results/bench.json, results/summary.csv")


def report(args):
    sys.path.insert(0, str(Path(__file__).parent))
    try:
        import report as rep
    except ImportError as e:
        die(f"missing Python package ({e.name}). Activate the venv or run: pip install -r requirements.txt")
    path = rep.make_report(RESULTS)
    say(f"\n== Report: {path}")
    return path


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", nargs="?", default="all",
                    choices=["check", "build", "render", "bench", "report", "all", "dashboard", "docs", "clean"])
    ap.add_argument("--port", type=int, default=8050, help="dashboard port (default 8050)")
    ap.add_argument("--preset", default="standard", choices=PRESETS)
    ap.add_argument("--threads", type=int, default=os.cpu_count(), help="max threads (default: all)")
    ap.add_argument("--no-mpi", action="store_true", help="skip MPI even if installed")
    ap.add_argument("--no-open", action="store_true", help="do not open the report in a browser")
    ap.add_argument("--force", action="store_true", help="rebuild even if up to date")
    args = ap.parse_args()
    p = PRESETS[args.preset]

    if args.command == "check":
        check(args)
    elif args.command == "build":
        build(args)
    elif args.command == "render":
        render(args, p, args.threads)
    elif args.command == "bench":
        bench(args, p, args.threads)
    elif args.command == "report":
        report(args)
    elif args.command == "dashboard":
        sys.path.insert(0, str(Path(__file__).parent))
        import dashboard
        dashboard.serve(port=args.port, open_browser=not args.no_open)
    elif args.command == "docs":
        sys.path.insert(0, str(Path(__file__).parent))
        import report as rep
        files = rep.export_docs(RESULTS, ROOT / "docs" / "images")
        say(f"copied {len(files)} files to docs/images")
    elif args.command == "clean":
        for d in (BUILD, RESULTS):
            shutil.rmtree(d, ignore_errors=True)
        say("removed build/ and results/")
    else:  # all
        check(args)
        build(args)
        render(args, p, args.threads)
        bench(args, p, args.threads)
        path = report(args)
        if not args.no_open:
            webbrowser.open(path.as_uri())


if __name__ == "__main__":
    main()
