"use strict";
// Parallel Fractal Generation dashboard.
// Execution tab: replays a recorded run row by row (who computed what, when).
// Analysis tab: charts of the finished run + strategy comparison.
// Course mapping tab: syllabus units with evidence from the latest results.

// Same order as worker_colour() in src/common.hpp
const COLORS = [
  [106, 174, 162], [236, 201, 120], [234, 165, 140], [143, 182, 220], [180, 171, 216],
  [150, 200, 160], [226, 160, 184], [200, 182, 140], [118, 160, 190], [222, 180, 110],
  [168, 198, 120], [150, 140, 198], [112, 190, 196], [232, 186, 160], [160, 170, 180],
  [196, 214, 168], [130, 186, 150], [214, 150, 140], [170, 200, 222], [205, 180, 214]];
const STRAT_COLORS = { static: "#e39a80", cyclic: "#e2bd68", dynamic: "#5fa497", guided: "#8fb6dc",
  queue: "#ab9fd4", steal: "#94c9ae" };
const INK = "#232a2a", MUTED = "#8c9695", GRID = "#eff1ef", PENDING = "#f2f4f2", TEAL = "#6aaea2", SAND = "#ecc978", CORAL = "#eaa58c";
const col = (w, a = 1) => { const c = COLORS[w % COLORS.length]; return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
const $ = (s) => document.querySelector(s);
const fmtS = (s) => s < 1 ? `${(s * 1000).toFixed(1)} ms` : `${s.toFixed(3)} s`;
const fmtN = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(2)} G` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} M`
  : n >= 1e4 ? `${(n / 1e3).toFixed(0)} k` : `${Math.round(n)}`;

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const fractalName = (cfg) => {
  const n = S.info.fractals[cfg.fractal].split("  ")[0].replace(/\s+[zZ].*$/, "");
  return cfg.fractal === "mandelbrot" && cfg.region !== "full" ? `${n}, ${cfg.region} region` : n;
};
const pct = (v) => `${Math.round(v * 100)}%`;

const S = { info: null, run: null, layer: "owner", images: {}, replay: null, compare: null };

// ------------------------------------------------------------------ setup --
async function api(path, body) {
  const r = await fetch(path, body ? { method: "POST", body: JSON.stringify(body) } : {});
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}

async function init() {
  S.info = await api("/api/info");
  const cpu = S.info.cpu;
  let chip = `${cpu.name}<br>${cpu.physical ? cpu.physical + " cores, " : ""}${cpu.logical} hardware threads`;
  if (cpu.hybrid) chip += `, ${cpu.p_logical} P + ${cpu.e_logical} E`;
  $("#cpu-chip").innerHTML = chip;

  const opt = (sel, entries) => { $(sel).innerHTML = entries.map(([v, t]) => `<option value="${v}">${t}</option>`).join(""); };
  opt("#fractal", Object.entries(S.info.fractals));
  opt("#region", S.info.regions.map((r) => [r, r[0].toUpperCase() + r.slice(1)]));
  opt("#resolution", S.info.resolutions.map((r) => [r, r.replace("x", "×")]));
  $("#resolution").value = "1280x720";
  opt("#strategy", Object.keys(S.info.strategies).map((s) => [s, s[0].toUpperCase() + s.slice(1)]));
  $("#strategy").value = "dynamic";
  $("#threads").max = cpu.logical;
  $("#threads").value = cpu.logical;

  const sync = () => {
    const f = $("#fractal").value, s = $("#strategy").value;
    $("#region-row").classList.toggle("hidden", f !== "mandelbrot");
    $("#julia-row").classList.toggle("hidden", f !== "julia");
    $("#strategy-desc").textContent = S.info.strategies[s];
    $("#chunk-row").classList.toggle("hidden", s === "static");
    $("#threads-val").textContent = $("#threads").value;
  };
  ["#fractal", "#strategy", "#threads"].forEach((s) => $(s).addEventListener("input", sync));
  // segmented strategy picker drives the hidden <select>
  $("#strategy-seg").innerHTML = Object.keys(S.info.strategies).map((s) => `<button data-s="${s}">${cap(s)}</button>`).join("");
  const markSeg = () => document.querySelectorAll("#strategy-seg button").forEach((b) => b.classList.toggle("active", b.dataset.s === $("#strategy").value));
  document.querySelectorAll("#strategy-seg button").forEach((b) => b.addEventListener("click", () => {
    $("#strategy").value = b.dataset.s;
    $("#strategy").dispatchEvent(new Event("input"));
  }));
  $("#strategy").addEventListener("input", markSeg);
  markSeg();
  sync();

  document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
  document.querySelectorAll("#layer-seg button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#layer-seg button").forEach((x) => x.classList.toggle("active", x === b));
    S.layer = b.dataset.layer;
    if (S.replay) { S.replay.state.fill(-1); drawFrame(S.replay.t); }
  }));
  $("#run").addEventListener("click", () => runRender());
  $("#replay-btn").addEventListener("click", () => startReplay());
  $("#skip-btn").addEventListener("click", () => { if (S.replay) S.replay.skip = true; });
  $("#compare-btn").addEventListener("click", runCompare);
  $("#toast-btn").addEventListener("click", () => { showTab("analysis"); $("#toast").classList.add("hidden"); });
  window.addEventListener("resize", () => { if (S.replay) drawFrame(S.replay.t); });
  let lanesW = 0;
  const lanesRO = new ResizeObserver(() => {
    const w = $("#lanes-canvas").clientWidth;
    if (w !== lanesW && S.run && S.replay) { lanesW = w; drawLanes(S.replay.t); }
  });
  lanesRO.observe($("#lanes-canvas"));
  renderSyllabus();
  drawEmptyCanvas();
  runRender({ quiet: true });  // open with a live run instead of an empty screen
}

function showTab(name) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab-page").forEach((p) => p.classList.toggle("active", p.id === `tab-${name}`));
  if (name === "analysis") { $("#analysis-dot").classList.remove("on"); setTimeout(resizeCharts, 0); }
}

function config() {
  return {
    fractal: $("#fractal").value, region: $("#region").value, resolution: $("#resolution").value,
    max_iter: Number($("#max-iter").value || 0), strategy: $("#strategy").value,
    threads: Number($("#threads").value), chunk: Number($("#chunk").value || 0),
    julia_re: Number($("#julia-re").value), julia_im: Number($("#julia-im").value),
  };
}

async function pollJob(id, onUpdate) {
  for (;;) {
    const j = await api(`/api/job/${id}`);
    onUpdate(j);
    if (j.status === "done") return j.result;
    if (j.status === "error") throw new Error(j.error);
    await new Promise((r) => setTimeout(r, 250));
  }
}

// ----------------------------------------------------------------- render --
async function runRender(opts = {}) {
  const cfg = config();
  S.quiet = !!opts.quiet;
  $("#run").disabled = true;
  $("#overlay").classList.remove("hidden");
  $("#overlay-msg").textContent = "Starting…";
  if (S.replay) S.replay.stop = true;
  try {
    const job = await api("/api/render", cfg);
    const result = await pollJob(job.id, (j) => { $("#overlay-msg").textContent = j.message; });
    await loadImages(result.images);
    S.run = prepareRun(result);
    $("#overlay").classList.add("hidden");
    startReplay();
  } catch (e) {
    $("#overlay-msg").textContent = `Error: ${e.message}`;
    setTimeout(() => $("#overlay").classList.add("hidden"), 4000);
  } finally {
    $("#run").disabled = false;
  }
}

function loadImages(urls) {
  return Promise.all(Object.entries(urls).map(([k, u]) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => { S.images[k] = img; res(); };
    img.onerror = rej;
    img.src = u;
  })));
}

// Precomputes everything the replay and the analysis need from the row log.
function prepareRun(result) {
  const r = result.rows, n = r.start.length, sum = result.summary;
  const W = sum.workers, T = Math.max(...r.end);
  const order = [...Array(n).keys()].sort((a, b) => r.start[a] - r.start[b]);
  const lastEnd = new Array(W).fill(0), firstStart = new Array(W).fill(Infinity);
  order.forEach((y) => {
    const w = r.worker[y];
    lastEnd[w] = Math.max(lastEnd[w], r.end[y]);
    firstStart[w] = Math.min(firstStart[w], r.start[y]);
  });
  // group consecutive rows taken by the same thread into "chunks" for the event log
  const chunks = [], prev = new Array(W).fill(null);
  const ownerOfBlock = (y) => Math.min(W - 1, Math.floor((y * W) / n));
  for (const y of order) {
    const w = r.worker[y], p = prev[w];
    if (p && y === p.r1 + 1 && r.start[y] - r.end[p.r1] < 2e-4) { p.r1 = y; continue; }
    const c = { w, r0: y, r1: y, start: r.start[y] };
    chunks.push(c);
    prev[w] = c;
  }
  const strat = result.config.strategy;
  chunks.forEach((c) => {
    if (strat === "steal" && ownerOfBlock(c.r0) !== c.w) { c.kind = "stole"; c.victim = ownerOfBlock(c.r0); }
    else if (strat === "static") c.kind = "block";
    else c.kind = "took";
  });
  const kinds = S.info.cpu.kinds || {};
  return { ...result, n, W, T, order, lastEnd, firstStart, chunks,
    cpuKind: (c) => kinds[c] && kinds[c] !== "core" ? kinds[c] : "" };
}

// ----------------------------------------------------------------- replay --
function startReplay() {
  const run = S.run;
  if (!run) return;
  if (S.replay) S.replay.stop = true;
  const canvas = $("#render-canvas");
  canvas.width = S.images.fractal.width;
  canvas.height = S.images.fractal.height;
  const choice = $("#replay-speed").value;
  const D = choice === "real" ? run.T : Number(choice);
  S.replay = { t: 0, D, state: new Int8Array(run.n).fill(-1), evIdx: 0, stop: false, skip: false, t0: performance.now(), lastUi: 0 };
  $("#events").innerHTML = "";
  $("#replay-btn").disabled = true;
  $("#skip-btn").disabled = false;
  const cfg = run.config;
  $("#render-title").textContent = `${fractalName(cfg)}, ${cfg.strategy} scheduling`;
  $("#render-sub").textContent = `${run.W} threads, ${cfg.resolution.replace("x", " × ")} pixels. ` +
    (choice === "real" ? `Shown in real time.` : `Computed in ${fmtS(run.T)}, replayed ${(D / run.T).toFixed(0)}× slower.`);
  $("#threads-sub").textContent = "row and CPU core";
  buildThreadList();
  requestAnimationFrame(tick);
}

function tick(now) {
  const rp = S.replay, run = S.run;
  if (!rp || rp.stop) return;
  rp.t = rp.skip ? run.T : Math.min(run.T, ((now - rp.t0) / 1000) * run.T / rp.D);
  drawFrame(rp.t, now);
  if (rp.t < run.T) requestAnimationFrame(tick);
  else finishReplay();
}

function drawEmptyCanvas() {
  const c = $("#render-canvas"), ctx = c.getContext("2d");
  ctx.fillStyle = PENDING;
  ctx.fillRect(0, 0, c.width, c.height);
}

function drawFrame(t, now = performance.now()) {
  const run = S.run, rp = S.replay;
  const canvas = $("#render-canvas"), ctx = canvas.getContext("2d");
  const img = S.images[S.layer], Wd = canvas.width;
  const r = run.rows;
  for (let y = 0; y < run.n; y++) {
    const st = r.end[y] <= t ? 2 : r.start[y] <= t ? 1 : 0;
    if (st === rp.state[y]) continue;
    rp.state[y] = st;
    if (st === 2) ctx.drawImage(img, 0, y, Wd, 1, 0, y, Wd, 1);
    else if (st === 1) { ctx.fillStyle = col(r.worker[y]); ctx.fillRect(0, y, Wd, 1); }
    else { ctx.fillStyle = PENDING; ctx.fillRect(0, y, Wd, 1); }
  }
  $("#time-fill").style.width = `${(t / run.T) * 100}%`;
  $("#time-label").textContent = `${fmtS(t)} of ${fmtS(run.T)}`;
  drawLanes(t);
  if (now - rp.lastUi > 80 || t >= run.T) { updateThreads(t); rp.lastUi = now; }
  pushEvents(t);
}

function drawLanes(t) {
  const run = S.run, cv = $("#lanes-canvas"), dpr = window.devicePixelRatio || 1;
  const laneH = Math.max(4, Math.min(12, Math.floor(104 / run.W)));
  const cssW = cv.clientWidth, cssH = laneH * run.W + 22;
  if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) {
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr); cv.style.height = `${cssH}px`;
  }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  const L = 0, plotW = cssW, sx = plotW / run.T;
  ctx.font = "11px Segoe UI, sans-serif";
  ctx.textBaseline = "middle";
  for (let w = 0; w < run.W; w++) {
    ctx.fillStyle = PENDING;
    ctx.fillRect(L, w * laneH + 1, plotW, laneH - 2);
  }
  const r = run.rows;
  for (let y = 0; y < run.n; y++) {
    if (r.start[y] > t) continue;
    const w = r.worker[y], x0 = L + r.start[y] * sx, x1 = L + Math.min(r.end[y], t) * sx;
    ctx.fillStyle = col(w);
    ctx.fillRect(x0, w * laneH + 1, Math.max(0.6, x1 - x0 + 0.4), laneH - 2);
  }
  const xt = L + t * sx;
  ctx.fillStyle = "rgba(35,42,42,.55)";
  ctx.fillRect(Math.min(xt, cssW - 1), 0, 1, laneH * run.W);
  // time axis
  ctx.fillStyle = MUTED;
  ctx.textBaseline = "top";
  for (let i = 0; i <= 4; i++) {
    const tt = (run.T * i) / 4, x = L + tt * sx;
    ctx.textAlign = i === 0 ? "left" : i === 4 ? "right" : "center";
    ctx.fillText(fmtS(tt), x, laneH * run.W + 6);
  }
  ctx.textAlign = "left";
}

function buildThreadList() {
  const run = S.run;
  $("#thread-list").innerHTML = [...Array(run.W).keys()].map((w) => `
    <div class="thr" id="thr-${w}">
      <div class="id"><span class="sw" style="background:${col(w)}"></span>T${w}</div>
      <div class="st">waiting</div>
      <div class="bar"><div style="width:0;background:${col(w)}"></div></div>
    </div>`).join("");
}

function updateThreads(t) {
  const run = S.run, r = run.rows;
  const busy = new Array(run.W).fill(0), active = new Array(run.W).fill(-1), done = new Array(run.W).fill(0);
  for (let y = 0; y < run.n; y++) {
    if (r.start[y] > t) continue;
    const w = r.worker[y];
    busy[w] += Math.min(r.end[y], t) - r.start[y];
    if (r.end[y] > t) active[w] = y; else done[w]++;
  }
  for (let w = 0; w < run.W; w++) {
    const el = $(`#thr-${w}`);
    if (!el) continue;
    const st = el.querySelector(".st");
    let text, cls = "";
    if (active[w] >= 0) {
      const cpu = r.cpu[active[w]], kind = run.cpuKind(cpu);
      text = `row ${active[w]}${cpu >= 0 ? `, CPU ${cpu}${kind ? " (" + kind + ")" : ""}` : ""}`;
      cls = "busy";
    } else if (t >= run.lastEnd[w] && run.lastEnd[w] > 0) {
      text = t >= run.T ? `done, ${done[w]} rows` : `idle, no rows left`;
      cls = t >= run.T ? "" : "idle";
    } else if (t < run.firstStart[w]) text = "starting";
    else text = "between chunks";
    st.textContent = text;
    st.className = `st ${cls}`;
    el.querySelector(".bar div").style.width = `${Math.min(100, (busy[w] / run.T) * 100)}%`;
  }
}

function pushEvents(t) {
  const run = S.run, rp = S.replay, box = $("#events");
  let added = false;
  while (rp.evIdx < run.chunks.length && run.chunks[rp.evIdx].start <= t) {
    const c = run.chunks[rp.evIdx++];
    const rows = c.r0 === c.r1 ? `row ${c.r0}` : `rows ${c.r0}–${c.r1}`;
    const verb = c.kind === "stole" ? `stole ${rows} from T${c.victim}` : c.kind === "block" ? `starts its block, ${rows}` : `took ${rows}`;
    const div = document.createElement("div");
    div.className = "ev";
    div.innerHTML = `<span class="t">${fmtS(c.start)}</span><span class="w" style="color:${col(c.w)}">T${c.w}</span><span>${verb}</span>`;
    box.prepend(div);
    added = true;
  }
  if (added) while (box.children.length > 300) box.lastChild.remove();
}

function finishReplay() {
  const run = S.run;
  $("#replay-btn").disabled = false;
  $("#skip-btn").disabled = true;
  const busy = run.summary.busy;
  const maxW = busy.indexOf(Math.max(...busy)), minW = busy.indexOf(Math.min(...busy));
  const div = document.createElement("div");
  div.className = "ev sum";
  div.textContent = `All ${run.n} rows done at ${fmtS(run.T)}. T${maxW} was busy ${fmtS(busy[maxW])}, ` +
    `T${minW} ${fmtS(busy[minW])}. Imbalance ${run.summary.imbalance.toFixed(2)}.`;
  $("#events").prepend(div);
  if (S.analysedId !== run.run_id) {
    S.analysedId = run.run_id;
    renderAnalysis();
    $("#analysis-dot").classList.add("on");
    if (!S.quiet) {
      $("#toast-msg").textContent = `Done in ${fmtS(run.T)}, ${(run.serial / run.T).toFixed(1)}× faster than one thread`;
      $("#toast").classList.remove("hidden");
      setTimeout(() => $("#toast").classList.add("hidden"), 7000);
    }
  }
}

// --------------------------------------------------------------- analysis --
const PLOT_LAYOUT = {
  paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
  font: { color: MUTED, family: "Segoe UI Variable Text, Segoe UI, sans-serif", size: 12 },
  margin: { l: 48, r: 10, t: 8, b: 40 },
  xaxis: { showgrid: false, zeroline: false, showline: false, title: { font: { size: 12 } } },
  yaxis: { gridcolor: GRID, zeroline: false, rangemode: "tozero", title: { font: { size: 12 } } },
  legend: { orientation: "h", y: -0.24 }, hoverlabel: { bgcolor: "#ffffff", bordercolor: GRID, font: { color: INK } },
};
const PLOT_CFG = { displayModeBar: false, responsive: true };
const layout = (extra) => {
  const l = JSON.parse(JSON.stringify(PLOT_LAYOUT));
  for (const [k, v] of Object.entries(extra || {})) l[k] = typeof v === "object" && !Array.isArray(v) && l[k] ? { ...l[k], ...v } : v;
  return l;
};
function resizeCharts() { document.querySelectorAll(".chart").forEach((c) => { if (c.data) Plotly.Plots.resize(c); }); }

function karpFlatt(S_, p) { return p > 1 ? (1 / S_ - 1 / p) / (1 - 1 / p) : 0; }

function renderAnalysis() {
  const run = S.run, sm = run.summary, cfg = run.config, r = run.rows;
  $("#analysis-empty").classList.add("hidden");
  $("#analysis-body").classList.remove("hidden");
  const speedup = run.serial / sm.wall, eff = speedup / run.W, kf = karpFlatt(speedup, run.W);
  const balanced = sm.imbalance < 1.15;
  $("#an-title").textContent = balanced
    ? `${cap(cfg.strategy)} scheduling kept all ${run.W} threads busy and ran ${speedup.toFixed(1)}× faster than one thread`
    : `With ${cfg.strategy} scheduling the busiest thread did ${sm.imbalance.toFixed(1)}× the average work, so the run was only ${speedup.toFixed(1)}× faster`;
  $("#an-sub").textContent = `${fractalName(cfg)}, ${cfg.resolution.replace("x", "×")} pixels, up to ${sm.max_iter} iterations per pixel, ` +
    `${fmtN(sm.total_iters)} iterations in total.`;
  const k = (label, value, desc, cls = "") => `<div class="fig ${cls}"><div class="v">${value}</div><div class="k">${label}</div><div class="d">${desc}</div></div>`;
  $("#kpis").innerHTML =
    k("Run time", fmtS(sm.wall), `one thread: ${fmtS(run.serial)}`) +
    k("Speedup", `${speedup.toFixed(2)}×`, "serial ÷ parallel time", speedup > run.W * 0.6 ? "good" : "") +
    k("Efficiency", pct(eff), `speedup ÷ ${run.W} threads`, eff > 0.7 ? "good" : eff < 0.45 ? "bad" : "") +
    k("Load imbalance", sm.imbalance.toFixed(2), "busiest ÷ average; 1.00 is ideal", balanced ? "good" : sm.imbalance > 1.5 ? "bad" : "") +
    k("Utilization", pct(sm.utilization), "time the threads were busy") +
    k("Serial fraction", kf.toFixed(3), "Karp–Flatt, from Amdahl's law");

  const threads = [...Array(run.W).keys()], names = threads.map((w) => `T${w}`);
  const busyPct = sm.busy.map((b) => b / sm.wall);
  const hi = busyPct.indexOf(Math.max(...busyPct)), lo = busyPct.indexOf(Math.min(...busyPct));
  $("#h-busy").textContent = busyPct[lo] > 0.85
    ? `Every thread was busy for ${pct(busyPct[lo])} to ${pct(busyPct[hi])} of the run`
    : `T${hi} was busy for ${pct(busyPct[hi])} of the run, T${lo} for only ${pct(busyPct[lo])}`;
  const totalRows0 = sm.rows.reduce((a, b) => a + b, 0), totalWork0 = sm.work.reduce((a, b) => a + b, 0);
  const ratio = threads.map((w) => (sm.work[w] / totalWork0) / Math.max(1e-9, sm.rows[w] / totalRows0));
  const rw = ratio.indexOf(Math.max(...ratio));
  $("#h-share").textContent = balanced
    ? `Threads took between ${Math.min(...sm.rows)} and ${Math.max(...sm.rows)} rows, so the work came out even`
    : `T${rw} computed ${pct(sm.rows[rw] / totalRows0)} of the rows but ${pct(sm.work[rw] / totalWork0)} of the work`;
  $("#h-rows").textContent = `The costliest row needed ${fmtN(Math.max(...r.iters))} iterations, the cheapest ${fmtN(Math.min(...r.iters))}`;
  const speeds = threads.map((w) => (sm.busy[w] > 0 ? sm.work[w] / sm.busy[w] / 1e6 : 0)).filter((v) => v > 0);
  $("#h-speed").textContent = `Threads computed ${Math.round(Math.min(...speeds))} to ${Math.round(Math.max(...speeds))} million iterations per second`;
  const colors = threads.map((w) => col(w));
  const ms = (s) => s * 1000;

  // busy time per thread
  Plotly.react("ch-busy", [{ type: "bar", x: names, y: sm.busy.map(ms), marker: { color: colors },
    hovertemplate: "%{x}: %{y:.2f} ms busy<extra></extra>" }],
  layout({ yaxis: { title: "busy time (ms)" }, shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: ms(sm.wall), y1: ms(sm.wall),
    line: { color: "#b9c1c0", dash: "dash", width: 1 } }] }), PLOT_CFG);

  // gantt
  const gantt = threads.map((w) => {
    const ys = [], base = [], len = [];
    for (let y = 0; y < run.n; y++) if (r.worker[y] === w) { base.push(ms(r.start[y])); len.push(ms(r.end[y] - r.start[y])); ys.push(`T${w}`); }
    return { type: "bar", orientation: "h", y: ys, base, x: len, marker: { color: col(w) }, hoverinfo: "skip", showlegend: false };
  });
  Plotly.react("ch-gantt", gantt, layout({ barmode: "overlay", bargap: 0.15, xaxis: { title: "time (ms)" },
    yaxis: { autorange: "reversed", type: "category" } }), PLOT_CFG);

  // cost per row
  Plotly.react("ch-rows", [{ type: "bar", x: [...Array(run.n).keys()], y: r.iters, marker: { color: r.worker.map((w) => col(w)) },
    hovertemplate: "row %{x}: %{y} iterations<extra></extra>" }],
  layout({ bargap: 0, xaxis: { title: "image row (top → bottom)" }, yaxis: { title: "iterations" } }), PLOT_CFG);

  // share of rows vs share of work
  const totalRows = sm.rows.reduce((a, b) => a + b, 0), totalWork = sm.work.reduce((a, b) => a + b, 0);
  Plotly.react("ch-share", [
    { type: "bar", name: "share of rows", x: names, y: sm.rows.map((v) => (v / totalRows) * 100), marker: { color: "#d6e9e5" } },
    { type: "bar", name: "share of work (iterations)", x: names, y: sm.work.map((v) => (v / totalWork) * 100), marker: { color: TEAL } },
  ], layout({ barmode: "group", yaxis: { title: "% of total", ticksuffix: "%" } }), PLOT_CFG);

  // throughput per thread and dominant core type
  const kindOf = threads.map((w) => {
    const c = { P: 0, E: 0 };
    for (let y = 0; y < run.n; y++) if (r.worker[y] === w) { const k2 = run.cpuKind(r.cpu[y]); if (k2) c[k2]++; }
    return c.P + c.E === 0 ? "" : c.P >= c.E ? "P" : "E";
  });
  Plotly.react("ch-speed", [{ type: "bar", x: names.map((n, i) => kindOf[i] ? `${n} (${kindOf[i]})` : n),
    y: threads.map((w) => (sm.busy[w] > 0 ? sm.work[w] / sm.busy[w] / 1e6 : 0)),
    marker: { color: threads.map((w) => kindOf[w] === "E" ? SAND : kindOf[w] === "P" ? TEAL : col(w)) },
    hovertemplate: "%{x}: %{y:.0f} M iterations/s<extra></extra>" }],
  layout({ yaxis: { title: "M iterations / s" } }), PLOT_CFG);
  $("#ch-speed-sub").textContent = S.info.cpu.hybrid
    ? "Million iterations per second while busy. Teal = mostly ran on performance cores, sand = efficiency cores."
    : "Million iterations per second while busy. Lower bars shared a physical core with another thread.";

  $("#compare-btn").textContent = S.compare && sameSettings(S.compare.config, cfg) ? "Run comparison again" : "Run comparison";
  renderSyllabus();
}

function sameSettings(a, b) {
  return ["fractal", "region", "resolution", "max_iter", "julia_re", "julia_im", "threads"].every((k) => a[k] === b[k]);
}

// --------------------------------------------------------------- compare --
async function runCompare() {
  if (!S.run) return;
  const cfg = { ...S.run.config };
  $("#compare-btn").disabled = true;
  $("#cmp-progress").classList.remove("hidden");
  try {
    const job = await api("/api/compare", cfg);
    const result = await pollJob(job.id, (j) => {
      $("#cmp-fill").style.width = `${j.progress * 100}%`;
      $("#cmp-msg").textContent = `${j.message} · ${Math.round(j.progress * 100)}%`;
      if (j.extra.serial && j.partial.length) drawCompare({ serial: j.extra.serial, runs: j.partial, config: cfg });
    });
    S.compare = result;
    drawCompare(result);
    $("#cmp-msg").textContent = "Comparison complete";
    renderSyllabus();
  } catch (e) {
    $("#cmp-msg").textContent = `Error: ${e.message}`;
  } finally {
    $("#compare-btn").disabled = false;
    $("#compare-btn").textContent = "Run comparison again";
  }
}

function amdahlFit(points) {  // least squares over f in [0, 0.5]
  let best = { f: 0, err: Infinity };
  for (let f = 0; f <= 0.5; f += 0.0005) {
    const err = points.reduce((a, [p, s]) => a + (1 / (f + (1 - f) / p) - s) ** 2, 0);
    if (err < best.err) best = { f, err };
  }
  return best.f;
}

function drawCompare(res) {
  const scaling = res.runs.filter((r) => r.experiment === "scaling");
  const strategies = Object.keys(STRAT_COLORS).filter((s) => scaling.some((r) => r.strategy === s));
  const series = (metric) => strategies.map((s) => {
    const pts = scaling.filter((r) => r.strategy === s).sort((a, b) => a.workers - b.workers);
    return { type: "scatter", mode: "lines+markers", name: s, x: pts.map((p) => p.workers),
      y: pts.map((p) => metric(p)), line: { color: STRAT_COLORS[s], width: 2.5 }, marker: { size: 7 } };
  });
  const maxT = Math.max(...scaling.map((r) => r.workers), 1);
  const sp = series((p) => res.serial / p.wall);
  const dyn = scaling.filter((r) => r.strategy === "dynamic").map((r) => [r.workers, res.serial / r.wall]);
  const extra = [{ type: "scatter", mode: "lines", name: "ideal", x: [1, maxT], y: [1, maxT], line: { color: "#a9b4b2", dash: "dash", width: 1.5 } }];
  if (dyn.length >= 3) {
    const f = amdahlFit(dyn), xs = [...Array(maxT).keys()].map((i) => i + 1);
    extra.push({ type: "scatter", mode: "lines", name: `Amdahl fit (f = ${(f * 100).toFixed(1)}%)`, x: xs,
      y: xs.map((p) => 1 / (f + (1 - f) / p)), line: { color: "#8c9695", dash: "dot", width: 1.5 } });
    $("#amdahl-note").textContent = `Dashed: ideal. Dotted: Amdahl's law fitted to dynamic, serial fraction f = ${(f * 100).toFixed(1)}%.`;
    res.amdahl = f;
  }
  const ax = { xaxis: { title: "threads", dtick: maxT > 8 ? 2 : 1 } };
  Plotly.react("ch-speedup", [...sp, ...extra], layout({ ...ax, yaxis: { title: "speedup" } }), PLOT_CFG);
  Plotly.react("ch-imb", series((p) => p.imbalance), layout({ ...ax, yaxis: { title: "imbalance" } }), PLOT_CFG);
  Plotly.react("ch-eff", series((p) => (res.serial / p.wall / p.workers) * 100),
    layout({ ...ax, yaxis: { title: "efficiency", ticksuffix: "%", range: [0, 110] } }), PLOT_CFG);
  const ch = res.runs.filter((r) => r.experiment === "chunk").sort((a, b) => a.chunk - b.chunk);
  if (ch.length) {
    Plotly.react("ch-chunk", [
      { type: "scatter", mode: "lines+markers", name: "time (ms)", x: ch.map((c) => c.chunk), y: ch.map((c) => c.wall * 1000), line: { color: TEAL, width: 2.5 } },
      { type: "scatter", mode: "lines+markers", name: "imbalance", x: ch.map((c) => c.chunk), y: ch.map((c) => c.imbalance), yaxis: "y2", line: { color: CORAL, dash: "dot" } },
    ], layout({ xaxis: { title: "rows per chunk", type: "log", tickvals: ch.map((c) => c.chunk) }, yaxis: { title: "time (ms)" },
      yaxis2: { title: "imbalance", overlaying: "y", side: "right", gridcolor: "rgba(0,0,0,0)" }, margin: { r: 56 } }), PLOT_CFG);
  }
  const atMax = scaling.filter((r) => r.workers === maxT).sort((a, b) => a.wall - b.wall);
  const stAt = atMax.find((r) => r.strategy === "static");
  if (atMax.length && stAt && atMax.length === strategies.length)
    $("#cmp-title").textContent = `At ${maxT} threads ${atMax[0].strategy} reached ${(res.serial / atMax[0].wall).toFixed(1)}×, static ${(res.serial / stAt.wall).toFixed(1)}×`;
  if (atMax.length) {
    $("#cmp-table").innerHTML = `<table><tr><th>Strategy (${maxT} threads)</th><th>Time</th><th>Speedup</th><th>Efficiency</th><th>Imbalance</th><th>Utilization</th></tr>
      <tr><td>serial (1 thread)</td><td>${fmtS(res.serial)}</td><td>1.00×</td><td>100%</td><td>–</td><td>–</td></tr>
      ${atMax.map((r, i) => { const s = res.serial / r.wall; return `<tr class="${i === 0 ? "best" : ""}"><td>${r.strategy}</td><td>${fmtS(r.wall)}</td>
        <td>${s.toFixed(2)}×</td><td>${((s / r.workers) * 100).toFixed(0)}%</td><td>${r.imbalance.toFixed(2)}</td><td>${(r.utilization * 100).toFixed(0)}%</td></tr>`; }).join("")}</table>`;
  }
}

// --------------------------------------------------------------- syllabus --
function evidence() {
  const ev = {}, run = S.run, cmp = S.compare, cpu = S.info ? S.info.cpu : null;
  if (cpu) ev.cpu = `${cpu.name}: ${cpu.physical || "?"} cores, ${cpu.logical} hardware threads${cpu.hybrid ? `, ${cpu.p_logical} P + ${cpu.e_logical} E logical CPUs` : ""}`;
  if (run) {
    const s = run.serial / run.summary.wall, r = run.rows;
    ev.speedup = `Last run: ${run.config.strategy} on ${run.W} threads, speedup ${s.toFixed(2)}×, efficiency ${((s / run.W) * 100).toFixed(0)}%, Karp–Flatt serial fraction ${karpFlatt(s, run.W).toFixed(3)}`;
    ev.tasks = `${run.n} tasks (rows); cheapest ${Math.min(...r.iters)} iterations, most expensive ${fmtN(Math.max(...r.iters))}`;
    ev.imbalance = `Last run imbalance ${run.summary.imbalance.toFixed(2)} (${run.config.strategy})`;
    ev.reduction = run.summary.reduced_iters
      ? `reduction(+) total ${fmtN(run.summary.reduced_iters)} = per-row sum ${fmtN(run.summary.total_iters)}`
      : `Run static, cyclic, dynamic or guided to see the reduction result`;
    const cpus = new Set(r.cpu.filter((c) => c >= 0));
    ev.placement = `Last run used ${cpus.size} different logical CPUs for ${run.W} threads`;
    if (run.config.strategy === "steal") ev.steal = `Last run: ${run.summary.steals} successful steals`;
  }
  if (cmp) {
    const sc = cmp.runs.filter((x) => x.experiment === "scaling"), maxT = Math.max(...sc.map((x) => x.workers));
    const at = (s) => sc.find((x) => x.strategy === s && x.workers === maxT);
    const st = at("static"), dy = at("dynamic"), q = at("queue"), stl = at("steal");
    if (st && dy) ev.mapping = `At ${maxT} threads: static ${(cmp.serial / st.wall).toFixed(2)}× (imbalance ${st.imbalance.toFixed(2)}) vs dynamic ${(cmp.serial / dy.wall).toFixed(2)}× (imbalance ${dy.imbalance.toFixed(2)})`;
    if (q && stl) ev.queue = `queue ${(cmp.serial / q.wall).toFixed(2)}×, steal ${(cmp.serial / stl.wall).toFixed(2)}× at ${maxT} threads`;
    const ch = cmp.runs.filter((x) => x.experiment === "chunk").sort((a, b) => a.wall - b.wall);
    if (ch.length) { const worst = ch[ch.length - 1]; ev.chunk = `Best chunk ${ch[0].chunk} rows (${fmtS(ch[0].wall)}); worst ${worst.chunk} rows (${fmtS(worst.wall)}, imbalance ${worst.imbalance.toFixed(2)})`; }
    if (cmp.amdahl !== undefined) ev.amdahl = `Amdahl fit to dynamic: serial fraction f = ${(cmp.amdahl * 100).toFixed(1)}%, maximum speedup 1/f ≈ ${cmp.amdahl > 0 ? (1 / cmp.amdahl).toFixed(0) : "∞"}×`;
    const dynPts = sc.filter((x) => x.strategy === "dynamic").sort((a, b) => a.workers - b.workers);
    if (cpu && cpu.physical && dynPts.length > 1) {
      const atP = dynPts.filter((x) => x.workers <= cpu.physical).pop(), atL = dynPts[dynPts.length - 1];
      if (atP && atL && atL.workers > atP.workers) ev.smt = `dynamic: ${(cmp.serial / atP.wall).toFixed(2)}× at ${atP.workers} threads → ${(cmp.serial / atL.wall).toFixed(2)}× at ${atL.workers} threads (extra threads share physical cores)`;
    }
  }
  return ev;
}

const SYLLABUS = [
  { unit: "Unit I", title: "Fundamentals of computer design", items: [
    { c: "Quantitative principles: speedup and Amdahl's law", impl: true,
      w: "Speedup, efficiency and the Karp–Flatt serial fraction are computed for every run; the comparison fits Amdahl's law to the measured speedups.", e: ["speedup", "amdahl"] },
    { c: "Classes of computers", impl: true,
      w: "Runs on a multicore laptop CPU: a small symmetric shared-memory multiprocessor.", e: ["cpu"] },
    { c: "Trends in power", impl: true,
      w: "Laptop CPUs change clock speed with power and temperature, and Windows may throttle background programs (EcoQoS). The engine opts out of power throttling and does a warm-up run so measurements are stable." },
    { c: "Pipelining and hazards", impl: false,
      w: "Each pixel's loop z → z² + c is a chain of read-after-write data hazards: step n+1 needs the result of step n. Parallelism therefore comes from independent pixels, not from inside one pixel." },
  ] },
  { unit: "Unit II", title: "Multiprocessors and thread-level parallelism", items: [
    { c: "Symmetric shared-memory architecture", impl: true,
      w: "All OpenMP threads write into one shared image buffer; no data is copied between threads.", e: ["placement"] },
    { c: "Cache coherence and false sharing", impl: true,
      w: "Work-stealing ranges are aligned to 64-byte cache lines (alignas(64)) so locks of different threads never share a line. Each row is a separate block of memory, so threads write to different cache lines." },
    { c: "Performance of SMP: cores vs hardware threads", impl: true,
      w: "Speedup grows almost linearly up to the number of physical cores, then more slowly, because two hardware threads (SMT) share one core.", e: ["smt"] },
    { c: "Heterogeneous cores (P-cores and E-cores)", impl: true,
      w: "The logical CPU of every row is recorded. On hybrid CPUs the Analysis tab shows throughput per thread and core type; static scheduling cannot adapt to slower cores, dynamic scheduling can.", e: ["cpu"] },
  ] },
  { unit: "Unit III", title: "Parallel algorithm design and OpenMP", items: [
    { c: "Decomposition and task characteristics", impl: true,
      w: "Data decomposition: one image row is one task. Tasks are independent, but their sizes vary widely and are unknown in advance.", e: ["tasks"] },
    { c: "Mapping techniques for load balancing", impl: true,
      w: "Static block and cyclic mapping; dynamic mapping with a centralised queue (schedule(dynamic), atomic counter) and a distributed scheme (work stealing).", e: ["mapping", "imbalance"] },
    { c: "Containing interaction overheads", impl: true,
      w: "Chunk size trades scheduling overhead against balance; work stealing only interacts when a thread runs out of work.", e: ["chunk", "steal"] },
    { c: "OpenMP work-sharing and runtime routines", impl: true,
      w: "#pragma omp parallel for with schedule(runtime) + omp_set_schedule, omp_get_wtime, omp_get_thread_num, omp_get_max_threads, omp_set_dynamic." },
    { c: "OpenMP data scoping", impl: true,
      w: "default(none) with explicit shared(...) and firstprivate(...) clauses, and reduction(+ : total) for the iteration count.", e: ["reduction"] },
    { c: "OpenMP synchronization", impl: true,
      w: "#pragma omp atomic capture for the shared work counter, #pragma omp atomic for the steal counter, and omp_lock_t locks around each thread's work range.", e: ["queue"] },
  ] },
  { unit: "Unit IV", title: "Message passing (MPI)", items: [
    { c: "Message-passing master–worker", impl: true,
      w: "src/fractal_mpi.cpp: rank 0 hands out chunks of rows; workers return results with MPI_Send/MPI_Recv and receive the next chunk (MPI_ANY_SOURCE, tags for work and stop). Optional: requires an MPI installation." },
    { c: "Static decomposition with result gathering", impl: true,
      w: "Static and cyclic MPI modes: every rank computes its own rows and the results are collected on rank 0 (MPI_Probe + MPI_Get_count for variable-size messages)." },
  ] },
  { unit: "Unit V", title: "GPU programming", items: [
    { c: "CUDA threads, blocks and grids", impl: false,
      w: "One CUDA thread per pixel, 16×16 thread blocks, and a grid that covers the image." },
    { c: "Warps and divergence", impl: false,
      w: "32 threads of a warp execute together, so a warp is as slow as its most expensive pixel. Near the set boundary neighbouring pixels need very different iteration counts: the same load imbalance, at warp level. The block scheduler on the streaming multiprocessors then balances blocks dynamically, like schedule(dynamic)." },
  ] },
];

function renderSyllabus() {
  const ev = evidence();
  $("#syllabus").innerHTML = SYLLABUS.map((u) => `
    <section class="unit"><div class="num">${SYLLABUS.indexOf(u) + 1}</div><div>
      <h2>${u.title}</h2>
      ${u.items.map((it) => {
        const lines = (it.e || []).map((k) => ev[k]).filter(Boolean);
        const pending = (it.e || []).length && !lines.length;
        return `<div class="item"><div class="c">${it.c}<span class="kind">${it.impl ? "Implemented" : "Discussed, not implemented"}</span></div>
          <div><div class="w">${it.w}</div>
          ${lines.map((l) => `<div class="e"><b>Measured:</b> ${l}</div>`).join("")}
          ${pending ? `<div class="e na">Measured values appear after a render${["mapping", "chunk", "amdahl", "smt", "queue"].some((k) => (it.e || []).includes(k)) ? " and the comparison" : ""}.</div>` : ""}</div></div>`;
      }).join("")}
    </div></section>`).join("");
}

init().catch((e) => { $("#cpu-chip").textContent = `Dashboard error: ${e.message}`; });
