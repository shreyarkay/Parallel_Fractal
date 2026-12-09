"""Turns results/ (bench.json, logs/*.csv, images/*.png) into graphs, an animation
and a single results/report.html page."""
import csv
import html
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402

# Same order as worker_colour() in src/common.hpp
WORKER_COLOURS = [
    (106, 174, 162), (236, 201, 120), (234, 165, 140), (143, 182, 220), (180, 171, 216),
    (150, 200, 160), (226, 160, 184), (200, 182, 140), (118, 160, 190), (222, 180, 110),
    (168, 198, 120), (150, 140, 198), (112, 190, 196), (232, 186, 160), (160, 170, 180),
    (196, 214, 168), (130, 186, 150), (214, 150, 140), (170, 200, 222), (205, 180, 214)]
STRATEGY_STYLE = {
    "static": ("#e39a80", "o"), "cyclic": ("#e2bd68", "s"), "dynamic": ("#5fa497", "^"),
    "guided": ("#8fb6dc", "v"), "queue": ("#ab9fd4", "D"), "steal": ("#94c9ae", "P")}
DESCRIPTIONS = {
    "static": "one contiguous block of rows per thread",
    "cyclic": "rows dealt round-robin (static, chunk 1)",
    "dynamic": "idle threads grab the next chunk (OpenMP dynamic)",
    "guided": "chunks start large and shrink (OpenMP guided)",
    "queue": "hand-written shared work queue (atomic counter)",
    "steal": "hand-written work stealing between threads",
}


def wc(i):
    r, g, b = WORKER_COLOURS[i % len(WORKER_COLOURS)]
    return (r / 255, g / 255, b / 255)


def read_log(path):
    rows = []
    with open(path) as f:
        for r in csv.DictReader(f):
            rows.append((int(r["row"]), int(r["worker"]), float(r["start"]), float(r["end"]), int(r["iters"])))
    return rows


def log_stats(rows):
    workers = max(r[1] for r in rows) + 1
    busy = np.zeros(workers)
    for _, w, s, e, _ in rows:
        busy[w] += e - s
    wall = max(r[3] for r in rows)
    return dict(workers=workers, busy=busy, wall=wall, imbalance=busy.max() / busy.mean())


def style_axes(ax, title, xlabel, ylabel):
    ax.set_title(title, fontsize=12, loc="left", fontweight="bold")
    ax.set_xlabel(xlabel)
    ax.set_ylabel(ylabel)
    ax.grid(alpha=0.3)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)


# ------------------------------------------------------------------ graphs --
def plot_scaling(runs, serial, out):
    files = []
    scaling = [r for r in runs if r["experiment"] == "scaling" and r["strategy"] != "serial"]
    mpi = [r for r in runs if r["experiment"] == "mpi"]
    if not scaling:
        return files
    tmax = max(r["workers"] for r in scaling)
    for metric, ylabel, title, fname in [
            ("speedup", "speedup  (serial time / parallel time)", "Speedup vs threads", "speedup.png"),
            ("efficiency", "efficiency  (speedup / threads)", "Parallel efficiency", "efficiency.png"),
            ("imbalance", "imbalance  (slowest thread / average)", "Load imbalance (1.0 = perfect)",
             "imbalance.png")]:
        fig, ax = plt.subplots(figsize=(8, 5))
        for s, (colour, marker) in STRATEGY_STYLE.items():
            pts = sorted((r["workers"], r) for r in scaling if r["strategy"] == s)
            if not pts:
                continue
            x = [t for t, _ in pts]
            if metric == "speedup":
                y = [serial / r["wall"] for _, r in pts]
            elif metric == "efficiency":
                y = [serial / r["wall"] / t for t, r in pts]
            else:
                y = [r["imbalance"] for _, r in pts]
            ax.plot(x, y, marker=marker, color=colour, label=s, lw=2)
        for s, ls in (("static", ":"), ("dynamic", "--")):
            pts = sorted((r["workers"], r) for r in mpi if r["strategy"] == s)
            if pts:
                x = [t for t, _ in pts]
                y = ([serial / r["wall"] for _, r in pts] if metric == "speedup" else
                     [serial / r["wall"] / t for t, r in pts] if metric == "efficiency" else
                     [r["imbalance"] for _, r in pts])
                ax.plot(x, y, ls=ls, color="black", marker="x", label=f"MPI {s}")
        if metric == "speedup":
            ax.plot([1, tmax], [1, tmax], color="grey", ls="--", lw=1, label="ideal")
        if metric == "efficiency":
            ax.axhline(1.0, color="grey", ls="--", lw=1)
        if metric == "imbalance":
            ax.axhline(1.0, color="grey", ls="--", lw=1)
        style_axes(ax, title, "threads / workers", ylabel)
        ax.legend(frameon=False, ncol=2)
        fig.tight_layout()
        fig.savefig(out / fname, dpi=110)
        plt.close(fig)
        files.append(fname)
    return files


def plot_chunks(runs, out):
    pts = sorted((r["chunk"], r) for r in runs if r["experiment"] == "chunk")
    if not pts:
        return None
    fig, ax = plt.subplots(figsize=(8, 5))
    x = [c for c, _ in pts]
    ax.plot(x, [r["wall"] for _, r in pts], marker="o", color="#2ca02c", lw=2, label="run time")
    ax.set_xscale("log", base=2)
    ax.set_xticks(x, [str(c) for c in x])
    style_axes(ax, f"Chunk size trade-off (dynamic, {pts[0][1]['workers']} threads)",
               "rows per chunk", "run time (s)")
    ax2 = ax.twinx()
    ax2.plot(x, [r["imbalance"] for _, r in pts], marker="s", color="#d62728", ls="--", label="imbalance")
    ax2.set_ylabel("imbalance", color="#d62728")
    ax2.spines["top"].set_visible(False)
    lines = ax.get_lines() + ax2.get_lines()
    ax.legend(lines, [l.get_label() for l in lines], frameon=False, loc="upper center")
    fig.tight_layout()
    fig.savefig(out / "chunk.png", dpi=110)
    plt.close(fig)
    return "chunk.png"


def plot_per_thread(logs, out):
    names = [n for n in ("static", "cyclic", "dynamic", "steal") if n in logs]
    if not names:
        return None
    fig, axes = plt.subplots(1, len(names), figsize=(4 * len(names), 4.2), sharey=True)
    axes = np.atleast_1d(axes)
    for ax, n in zip(axes, names):
        st = logs[n]["stats"]
        idx = np.arange(st["workers"])
        ax.bar(idx, st["busy"], color=[wc(i) for i in idx], edgecolor="black", lw=0.4)
        ax.axhline(st["wall"], color="black", ls="--", lw=1)
        ax.text(0, st["wall"], " total run time", va="bottom", fontsize=8)
        style_axes(ax, f"{n}  (imbalance {st['imbalance']:.2f})", "thread", "busy time (s)" if ax is axes[0] else "")
        ax.set_xticks(idx)
    fig.suptitle("Work done by each thread - flat bars = balanced", x=0.01, ha="left", fontsize=11)
    fig.tight_layout()
    fig.savefig(out / "per_thread.png", dpi=110)
    plt.close(fig)
    return "per_thread.png"


def plot_timeline(logs, out):
    names = [n for n in ("static", "cyclic", "dynamic", "steal") if n in logs]
    if not names:
        return None
    wall = max(logs[n]["stats"]["wall"] for n in names)
    fig, axes = plt.subplots(len(names), 1, figsize=(11, 2.0 + 1.6 * len(names)), sharex=True)
    axes = np.atleast_1d(axes)
    for ax, n in zip(axes, names):
        rows = logs[n]["rows"]
        workers = logs[n]["stats"]["workers"]
        for w in range(workers):
            segs = [(s, e - s) for _, ww, s, e, _ in rows if ww == w]
            ax.broken_barh(segs, (w - 0.4, 0.8), facecolors=wc(w), edgecolor="none")
        ax.axvline(logs[n]["stats"]["wall"], color="black", lw=1.2)
        ax.set_yticks(range(workers))
        ax.set_ylim(-0.6, workers - 0.4)
        ax.invert_yaxis()
        style_axes(ax, f"{n}: finished at {logs[n]['stats']['wall']:.3f}s", "", "thread")
        ax.tick_params(axis="y", labelsize=7)
    axes[-1].set_xlabel("time (s)  - coloured = computing, white gap = idle")
    axes[-1].set_xlim(0, wall * 1.02)
    fig.tight_layout()
    fig.savefig(out / "timeline.png", dpi=110)
    plt.close(fig)
    return "timeline.png"


# --------------------------------------------------------------- animation --
def _font(size):
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # Pillow < 10.1
        return ImageFont.load_default()


def make_animation(images, logs, out, names=("static", "dynamic"), width=480, frames=60):
    names = [n for n in names if n in logs and (images / f"{n}_owner.png").exists()]
    if len(names) < 2:
        return None
    panels = []
    for n in names:
        im = Image.open(images / f"{n}_owner.png").convert("RGB")
        h = round(im.height * width / im.width)
        arr = np.asarray(im.resize((width, h), Image.LANCZOS))
        rows = sorted(logs[n]["rows"])
        H = len(rows)
        start = np.array([r[2] for r in rows])
        end = np.array([r[3] for r in rows])
        blocks = np.linspace(0, H, h + 1).astype(int)
        bstart = np.array([start[a:max(b, a + 1)].min() for a, b in zip(blocks[:-1], blocks[1:])])
        bend = np.array([end[a:max(b, a + 1)].max() for a, b in zip(blocks[:-1], blocks[1:])])
        panels.append((n, arr, bstart, bend))
    t_end = max(p[3].max() for p in panels)
    head, gap = 34, 10
    W = width * len(panels) + gap * (len(panels) - 1)
    H = panels[0][1].shape[0] + head
    font = _font(18)
    out_frames = []
    for k in range(frames + 1):
        t = t_end * k / frames
        canvas = Image.new("RGB", (W, H), (18, 18, 18))
        draw = ImageDraw.Draw(canvas)
        for i, (n, arr, bs, be) in enumerate(panels):
            frame = np.full_like(arr, 35)
            done = be <= t
            busy = (bs <= t) & ~done
            frame[done] = arr[done]
            frame[busy] = 255
            x = i * (width + gap)
            canvas.paste(Image.fromarray(frame), (x, head))
            finished = be.max() <= t
            label = f"{n.upper()}  {'done ' + format(be.max(), '.2f') + 's' if finished else format(t, '.2f') + 's'}"
            draw.text((x + 6, 7), label, fill=(120, 255, 120) if finished else (235, 235, 235), font=font)
        out_frames.append(canvas)
    out_frames += [out_frames[-1]] * 20  # hold the final frame
    out_frames[0].save(out / "animation.gif", save_all=True, append_images=out_frames[1:],
                       duration=90, loop=0, optimize=True)
    return "animation.gif"


# ---------------------------------------------------------------- html page --
CSS = """
body{font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:1150px;margin:0 auto;padding:24px;
     background:#fafafa;color:#222;line-height:1.5}
h1{margin-bottom:4px} h2{margin-top:42px;border-bottom:2px solid #ddd;padding-bottom:4px}
.meta{color:#666;font-size:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px}
figure{margin:0;background:#fff;border:1px solid #e3e3e3;border-radius:6px;padding:8px}
figure img{width:100%;display:block;border-radius:3px}
figcaption{font-size:13px;color:#444;margin-top:6px}
img.wide{width:100%;background:#fff;border:1px solid #e3e3e3;border-radius:6px}
table{border-collapse:collapse;width:100%;background:#fff;font-size:14px}
th,td{border:1px solid #e3e3e3;padding:6px 10px;text-align:right} th{background:#f0f0f0}
td:first-child,th:first-child{text-align:left}
.note{background:#fff8e1;border-left:4px solid #f0b400;padding:10px 14px;font-size:14px}
"""


def fig(src, caption):
    return f'<figure><img src="{src}" loading="lazy"><figcaption>{caption}</figcaption></figure>'


def make_report(results):
    results = Path(results)
    images, logdir, plots = results / "images", results / "logs", results / "plots"
    plots.mkdir(parents=True, exist_ok=True)
    bench = json.loads((results / "bench.json").read_text()) if (results / "bench.json").exists() else None
    logs = {}
    for f in sorted(logdir.glob("*.csv")) if logdir.exists() else []:
        rows = read_log(f)
        if rows:
            logs[f.stem] = dict(rows=rows, stats=log_stats(rows))

    parts = [f"<!DOCTYPE html><html><head><meta charset='utf-8'><title>Parallel Fractal Generation"
             f" &amp; Dynamic Load Balancing</title><style>{CSS}</style></head><body>",
             "<h1>Parallel Fractal Generation &amp; Dynamic Load Balancing</h1>"]
    if bench:
        m = bench["meta"]
        parts.append(f"<p class='meta'>{html.escape(m['cpu'])} &middot; {m['hw_threads']} hardware threads"
                     f" &middot; {html.escape(m['os'])}<br>{m['width']}&times;{m['height']} pixels, "
                     f"max {m['max_iter']} iterations, median of {m['repeat']} runs &middot; "
                     f"preset <b>{m['preset']}</b> &middot; {m['date']}</p>")

    # 1. gallery
    gal = [(f"images/gallery_{r}_fractal.png", r) for r in ("full", "seahorse", "elephant", "spiral")
           if (images / f"gallery_{r}_fractal.png").exists()]
    if gal:
        parts.append("<h2>1. Generated fractals</h2><div class='grid'>" +
                     "".join(fig(s, f"Mandelbrot set: <b>{c}</b>") for s, c in gal) + "</div>")

    # 2. ownership maps
    own = [n for n in ("static", "cyclic", "dynamic", "steal") if (images / f"{n}_owner.png").exists()]
    if own:
        cards = []
        for n in own:
            st = logs.get(n, {}).get("stats")
            extra = f"<br>time {st['wall']:.3f}s &middot; imbalance <b>{st['imbalance']:.2f}</b>" if st else ""
            cards.append(fig(f"images/{n}_owner.png", f"<b>{n}</b>: {DESCRIPTIONS[n]}{extra}"))
        if (images / "static_work.png").exists():
            cards.append(fig("images/static_work.png", "<b>work map</b>: iterations per pixel "
                             "(white = expensive). The black inside of the set is the costly part."))
        parts.append("<h2>2. Which thread computed which pixel</h2>"
                     "<p>Each colour is one thread. With <b>static</b> scheduling every thread gets one band, so "
                     "the threads in the middle get most of the expensive black region. With <b>dynamic</b> "
                     "scheduling and <b>work stealing</b> the colours are mixed finely and every thread gets a "
                     "fair share.</p><div class='grid'>" + "".join(cards) + "</div>")

    anim = make_animation(images, logs, plots)
    if anim:
        parts.append("<h2>3. Watch the rendering</h2><p>Replay of the real per-row timings on the same time "
                     "scale. White rows are being computed right now.</p>"
                     f"<img class='wide' src='plots/{anim}'>")

    tl = plot_timeline(logs, plots)
    if tl:
        parts.append("<h2>4. Thread timeline</h2><p>Each bar is a thread; colour = busy, gap = idle. "
                     "Static threads finish at very different times; dynamic threads finish together.</p>"
                     f"<img class='wide' src='plots/{tl}'>")
    pt = plot_per_thread(logs, plots)
    if pt:
        parts.append(f"<h2>5. Work per thread</h2><img class='wide' src='plots/{pt}'>")

    if bench:
        runs, serial = bench["runs"], bench["meta"]["serial_wall"]
        sc = plot_scaling(runs, serial, plots)
        if sc:
            parts.append("<h2>6. Scaling</h2><div class='grid'>" +
                         "".join(f"<figure><img src='plots/{f}'></figure>" for f in sc) + "</div>")
            parts.append("<p class='note'>On CPUs with mixed core types (e.g. Intel P-cores + E-cores) or "
                         "hyper-threading, speedup flattens beyond the number of fast physical cores. Static "
                         "scheduling suffers most because slow cores receive as many rows as fast ones; dynamic "
                         "scheduling hands them less work automatically.</p>")
        ch = plot_chunks(runs, plots)
        if ch:
            parts.append("<h2>7. Chunk size</h2><p>Small chunks balance best but cost more scheduling "
                         "overhead; very large chunks behave like static scheduling again.</p>"
                         f"<img class='wide' src='plots/{ch}'>")
        mpi_imgs = [n for n in ("static", "cyclic", "dynamic") if (images / f"mpi_{n}_owner.png").exists()]
        if mpi_imgs:
            parts.append("<h2>8. MPI (separate processes)</h2><p>Same idea with message passing. In "
                         "<b>dynamic</b> mode rank 0 is a master that only hands out chunks to the "
                         "worker processes.</p><div class='grid'>" +
                         "".join(fig(f"images/mpi_{n}_owner.png", f"MPI <b>{n}</b>") for n in mpi_imgs) +
                         "</div>")
        tmax = max((r["workers"] for r in runs if r["experiment"] == "scaling"), default=1)
        rows = [r for r in runs if r["experiment"] == "scaling" and r["workers"] == tmax and r["strategy"] != "serial"]
        rows += [r for r in runs if r["experiment"] == "mpi"
                 and r["workers"] == max(x["workers"] for x in runs if x["experiment"] == "mpi")]
        table = ["<tr><th>strategy</th><th>workers</th><th>time (s)</th><th>speedup</th>"
                 "<th>efficiency</th><th>imbalance</th><th>utilization</th></tr>",
                 f"<tr><td>serial</td><td>1</td><td>{serial:.3f}</td><td>1.00</td><td>1.00</td>"
                 "<td>1.00</td><td>-</td></tr>"]
        for r in sorted(rows, key=lambda r: r["wall"], reverse=True):
            sp = serial / r["wall"]
            name = ("MPI " if r["program"] == "mpi" else "") + r["strategy"]
            table.append(f"<tr><td>{name}</td><td>{r['workers']}</td><td>{r['wall']:.3f}</td><td>{sp:.2f}</td>"
                         f"<td>{sp / r['workers']:.2f}</td><td>{r['imbalance']:.2f}</td>"
                         f"<td>{r['utilization'] * 100:.0f}%</td></tr>")
        parts.append("<h2>Results at maximum threads</h2><table>" + "".join(table) + "</table>"
                     "<p class='meta'>imbalance = busiest thread's time / average thread time; "
                     "utilization = average busy time / total run time. Full data: summary.csv, bench.json.</p>")
    parts.append("</body></html>")
    page = results / "report.html"
    page.write_text("\n".join(parts), encoding="utf-8")
    return page


def export_docs(results, docs):
    """Copies the key outputs (resized) to docs/images for the README."""
    results, docs = Path(results), Path(docs)
    docs.mkdir(parents=True, exist_ok=True)
    copied = []

    def save(src, name, width=None):
        if not src.exists():
            return
        im = Image.open(src)
        if width and im.width > width:
            im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        im.convert("RGB").save(docs / name, optimize=True)
        copied.append(name)

    for r in ("full", "seahorse", "elephant", "spiral"):
        save(results / "images" / f"gallery_{r}_fractal.png", f"fractal_{r}.png", 960)
    for n in ("static", "cyclic", "dynamic", "steal"):
        save(results / "images" / f"{n}_owner.png", f"owner_{n}.png", 960)
    save(results / "images" / "static_work.png", "work_map.png", 960)
    for p in ("speedup", "efficiency", "imbalance", "per_thread", "timeline", "chunk"):
        save(results / "plots" / f"{p}.png", f"{p}.png")
    if (results / "plots" / "animation.gif").exists():
        (docs / "animation.gif").write_bytes((results / "plots" / "animation.gif").read_bytes())
        copied.append("animation.gif")

    # full-resolution crops side by side, so thin stripes stay visible
    crops = [n for n in ("static", "cyclic", "dynamic") if (results / "images" / f"{n}_owner.png").exists()]
    if crops:
        tiles = []
        for n in crops:
            im = Image.open(results / "images" / f"{n}_owner.png").convert("RGB")
            w, h = im.width // 4, im.height // 3
            x, y = int(im.width * 0.55), int(im.height * 0.30)
            tiles.append(im.crop((x, y, x + w, y + h)))
        gap = 8
        sheet = Image.new("RGB", (sum(t.width for t in tiles) + gap * (len(tiles) - 1), tiles[0].height), "white")
        x = 0
        for t in tiles:
            sheet.paste(t, (x, 0))
            x += t.width + gap
        sheet.save(docs / "owner_zoom.png", optimize=True)
        copied.append("owner_zoom.png")
    write_results_md(results, docs.parent / "RESULTS.md")
    return copied


def write_results_md(results, path):
    """Writes docs/RESULTS.md: machine, settings and the results table of the last benchmark."""
    bench_file = Path(results) / "bench.json"
    if not bench_file.exists():
        return
    bench = json.loads(bench_file.read_text())
    m, runs = bench["meta"], bench["runs"]
    serial = m["serial_wall"]
    tmax = max(r["workers"] for r in runs if r["experiment"] == "scaling")
    best = sorted((r for r in runs if r["experiment"] == "scaling" and r["workers"] == tmax
                   and r["strategy"] != "serial"), key=lambda r: r["wall"], reverse=True)
    lines = [
        "# Results", "",
        f"* **CPU:** {m['cpu']} ({m['hw_threads']} hardware threads)",
        f"* **OS:** {m['os']}",
        f"* **Settings:** {m['width']}x{m['height']} pixels, max {m['max_iter']} iterations, "
        f"median of {m['repeat']} runs (preset `{m['preset']}`), {m['date'][:10]}", "",
        f"## All strategies at {tmax} threads", "",
        "| Strategy | Time (s) | Speedup | Efficiency | Imbalance |",
        "|---|---:|---:|---:|---:|",
        f"| serial (1 thread) | {serial:.3f} | 1.00x | 100% | - |"]
    for r in best:
        sp = serial / r["wall"]
        lines.append(f"| {r['strategy']} | {r['wall']:.3f} | {sp:.2f}x | {sp / r['workers'] * 100:.0f}% "
                     f"| {r['imbalance']:.2f} |")
    lines += ["", "Imbalance = busiest thread time / average thread time (1.00 = perfect).", "",
              "## Speedup by thread count", "",
              "| Strategy | " + " | ".join(str(t) for t in sorted({r['workers'] for r in runs
                                                                   if r['experiment'] == 'scaling'})) + " |"]
    counts = sorted({r["workers"] for r in runs if r["experiment"] == "scaling"})
    lines.append("|---|" + "---:|" * len(counts))
    for s in ("static", "cyclic", "dynamic", "guided", "queue", "steal"):
        by_t = {r["workers"]: serial / r["wall"] for r in runs
                if r["experiment"] == "scaling" and r["strategy"] == s}
        if by_t:
            lines.append(f"| {s} | " + " | ".join(f"{by_t[t]:.2f}x" if t in by_t else "-" for t in counts) + " |")
    lines += ["", "## Graphs", "", "![](images/timeline.png)", "", "![](images/per_thread.png)", "",
              "![](images/speedup.png)", "", "![](images/imbalance.png)", "", "![](images/chunk.png)", "",
              "Raw data: `results/summary.csv` and `results/bench.json` after a run.", ""]
    Path(path).write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    import sys
    print(make_report(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "results"))
