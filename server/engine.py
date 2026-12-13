"""TerrainMatch inference engine: data access, live profile extraction and multi-method matching.

Independent of HTTP so it can be unit-tested directly. All numbers it returns are computed from the
project's datasets, trained checkpoints and result files; nothing is synthesised.
"""

from __future__ import annotations

import json
import sys
import threading
import time
from functools import cached_property
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
import torch
from scipy.ndimage import map_coordinates, maximum_filter

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from baselines import detrended_std  # noqa: E402
from cnn_utils import embed, load_checkpoint, runs_dir  # noqa: E402
from dem_utils import load_project_config  # noqa: E402
from noise import degrade  # noqa: E402
from trajectories import HEADINGS, N_SAMPLES, SP  # noqa: E402

BASELINES = ("mse_raw", "mse_demean", "ncc", "mad_demean")
CNN_RUNS = ("supervised", "contrastive", "supervised_alt", "contrastive_alt")
LABELS = {
    "mse_raw": "Raw MSE", "mse_demean": "Demeaned MSE", "ncc": "NCC", "mad_demean": "Demeaned MAD",
    "cnn_supervised": "Supervised CNN", "cnn_contrastive": "Contrastive CNN",
    "cnn_supervised_alt": "Supervised CNN + altitude", "cnn_contrastive_alt": "Contrastive CNN + altitude",
    "cnn_contrastive+rerank": "Contrastive CNN + re-rank", "cnn_contrastive_alt+rerank": "Contrastive CNN + altitude + re-rank",
}
HIGHER_BETTER = {"ncc"} | {f"cnn_{r}" for r in CNN_RUNS}
AMBIGUITY_M = 300.0


class Engine:
    def __init__(self, root: Path = ROOT, device: str | None = None):
        self.root = root
        self.cfg = load_project_config()
        self.proc = root / self.cfg["paths"]["processed_data_dir"]
        self.results = root / self.cfg["paths"]["results_dir"]
        self.name = self.cfg["main_dataset"]
        self.px = float(self.cfg["dem"]["resolution_m"])
        self.tol = float(self.cfg["evaluation"]["localization_tolerance_m"])
        self.stride = int(self.cfg["profile"]["reference_db_stride_px"])
        self.device = torch.device(device or ("cuda" if torch.cuda.is_available() else "cpu"))
        self._lock = threading.Lock()
        self._emb: dict[tuple[str, str], torch.Tensor] = {}
        self.models: dict[str, tuple] = {}

    # ---------------- data ----------------
    @cached_property
    def dataset(self):
        return np.load(self.proc / f"{self.name}_dataset.npz")

    @cached_property
    def conditions(self):
        return np.load(self.proc / f"{self.name}_conditions.npz")

    @cached_property
    def blocks(self) -> list[dict]:
        with open(self.proc / f"{self.name}_blocks.json", encoding="utf-8") as f:
            return json.load(f)

    @cached_property
    def dem(self) -> np.ndarray:
        with rasterio.open(self.proc / f"{self.name}_masked.tif") as ds:
            z = ds.read(1).astype(np.float32)
            z[z == ds.nodata] = np.nan
        return z

    def split_arrays(self, split: str) -> dict:
        key = f"_split_{split}"
        if key not in self.__dict__:
            d = self.dataset
            arr = {k: d[f"{split}_{k}"] for k in ("db_X", "db_xy", "db_head", "db_block", "q_X", "q_xy", "q_head", "q_block")}
            Xc = arr["db_X"].astype(np.float64)
            Xc -= Xc.mean(1, keepdims=True)
            arr["db_Xc"] = Xc.astype(np.float32)
            nrm = np.linalg.norm(Xc, axis=1, keepdims=True)
            arr["db_unit"] = np.where(nrm > 1e-8, Xc / np.maximum(nrm, 1e-8), 0).astype(np.float32)
            blocks = [b for b in self.blocks if b["split"] == split]
            arr["blocks"] = blocks
            arr["rough"] = detrended_std(arr["q_X"])
            arr["tertiles"] = np.percentile(arr["rough"], [33.3, 66.7])
            self.__dict__[key] = arr
        return self.__dict__[key]

    # ---------------- models ----------------
    def available_models(self) -> list[str]:
        return [r for r in CNN_RUNS if (runs_dir() / r / "model.pt").is_file()]

    def model(self, run: str):
        if run not in self.models:
            path = runs_dir() / run / "model.pt"
            if not path.is_file():
                raise FileNotFoundError(f"checkpoint for '{run}' not found; train it with src/train.py")
            self.models[run] = load_checkpoint(path, self.device)
        return self.models[run]

    def db_embeddings(self, run: str, split: str) -> torch.Tensor:
        key = (run, split)
        with self._lock:
            if key not in self._emb:
                model, ck = self.model(run)
                ck_path = runs_dir() / run / "model.pt"
                cache = self.results / "embeddings" / f"{run}_{split}.npy"
                stamp = cache.with_suffix(".stamp")
                tag = f"{ck_path.stat().st_mtime_ns}"
                if cache.is_file() and stamp.is_file() and stamp.read_text() == tag:
                    e = torch.from_numpy(np.load(cache)).to(self.device)
                else:
                    e = embed(model, self.split_arrays(split)["db_X"], ck["config"]["features"], self.device)
                    cache.parent.mkdir(parents=True, exist_ok=True)
                    np.save(cache, e.cpu().numpy())
                    stamp.write_text(tag)
                self._emb[key] = e
        return self._emb[key]

    def warmup(self) -> None:
        for split in ("test", "val"):
            self.split_arrays(split)
            for run in self.available_models():
                self.db_embeddings(run, split)

    # ---------------- profiles ----------------
    def extract_profile(self, row: float, col: float, heading: int) -> dict:
        """Bilinear profile from the full region raster, start (row, col) in raster pixels."""
        i = np.arange(N_SAMPLES) * SP
        th = HEADINGS[heading % len(HEADINGS)]
        s, c = np.sin(th), np.cos(th)
        s = 0.0 if abs(s) < 1e-12 else s
        c = 0.0 if abs(c) < 1e-12 else c
        rr, cc = row + i * s, col + i * c
        prof = map_coordinates(self.dem, np.stack([rr, cc]), order=1, mode="constant", cval=np.nan)
        valid = bool(np.isfinite(prof).all())
        return {"profile": [None if not np.isfinite(v) else round(float(v), 2) for v in prof], "valid": valid,
                "start": [float(row), float(col)], "end": [float(rr[-1]), float(cc[-1])], "heading": int(heading)}

    def query(self, split: str, index: int, condition: str | None, noise: dict | None) -> np.ndarray:
        a = self.split_arrays(split)
        if condition:
            key = f"{split}_{condition}"
            if key not in self.conditions.files:
                raise KeyError(f"unknown condition '{condition}'")
            return self.conditions[key][index].astype(np.float32)
        clean = a["q_X"][index:index + 1]
        if noise:
            y, _ = degrade(clean, sigma=float(noise.get("sigma", 0)), bias=float(noise.get("bias", 0)),
                           drift=float(noise.get("drift", 0)), keep=float(noise.get("keep", 1.0)),
                           seed=int(noise.get("seed", 0)))
            return y[0]
        return clean[0].astype(np.float32)

    # ---------------- matching ----------------
    def scores(self, method: str, q: np.ndarray, split: str) -> np.ndarray:
        """Score of every database entry; for all methods larger = better (distances are negated)."""
        a = self.split_arrays(split)
        if method == "mse_raw":
            return -((a["db_X"] - q[None, :]) ** 2).mean(1)
        qc = q - q.mean()
        if method == "mse_demean":
            return -((a["db_Xc"] - qc[None, :]) ** 2).mean(1)
        if method == "mad_demean":
            return -np.abs(a["db_Xc"] - qc[None, :]).mean(1)
        if method == "ncc":
            n = np.linalg.norm(qc)
            return a["db_unit"] @ (qc / n) if n > 1e-8 else np.zeros(len(a["db_X"]), np.float32)
        if method.startswith("cnn_"):
            run = method[4:]
            model, ck = self.model(run)
            with torch.no_grad():
                z = embed(model, q[None, :], ck["config"]["features"], self.device)
                return (self.db_embeddings(run, split) @ z[0]).cpu().numpy()
        raise ValueError(f"unknown method '{method}'")

    def similarity_map(self, s: np.ndarray, split: str, block_local: int) -> dict:
        """Max over headings of the score at every database start inside one block, as a 2-D grid."""
        a = self.split_arrays(split)
        b = a["blocks"][block_local]
        m = a["db_block"] == block_local
        xy = a["db_xy"][m]
        r = np.round(xy[:, 0] / self.px - b["row"]).astype(int)
        c = np.round(xy[:, 1] / self.px - b["col"]).astype(int)
        r0, c0 = r.min(), c.min()
        gi, gj = (r - r0) // self.stride, (c - c0) // self.stride
        n = int(max(gi.max(), gj.max()) + 1)
        grid = np.full((n, n), -np.inf, dtype=np.float32)
        np.maximum.at(grid, (gi, gj), s[m])
        finite = np.isfinite(grid)
        # Percentile rank within the block: comparable across metrics with different score scales.
        rank = np.full(grid.shape, np.nan, dtype=np.float32)
        vals = grid[finite]
        order = vals.argsort(kind="stable")
        pct = np.empty_like(vals)
        pct[order] = np.arange(len(vals)) / max(1, len(vals) - 1)
        rank[finite] = pct
        return {"block": b["id"], "origin_px": [int(r0), int(c0)], "stride_px": self.stride, "n": n,
                "grid": [[None if not np.isfinite(v) else round(float(v), 4) for v in row] for row in rank]}

    def match(self, split: str, index: int, condition: str | None = None, noise: dict | None = None,
              methods: list[str] | None = None, maps: list[str] | None = None, k: int = 5) -> dict:
        a = self.split_arrays(split)
        q = self.query(split, index, condition, noise)
        true_xy = a["q_xy"][index]
        methods = methods or (list(BASELINES) + [f"cnn_{r}" for r in self.available_models()])
        maps = maps if maps is not None else methods
        true_block = int(a["q_block"][index])
        out = {"split": split, "index": index, "condition": condition, "noise": noise,
               "query": np.round(q, 2).tolist(), "clean": np.round(a["q_X"][index], 2).tolist(),
               "true_xy": true_xy.tolist(), "true_heading": int(a["q_head"][index]),
               "true_block": a["blocks"][true_block]["id"], "roughness": float(a["rough"][index]),
               "terrain": self._terrain_class(float(a["rough"][index]), a["tertiles"]), "results": {}}
        for mth in methods:
            t0 = time.perf_counter()
            s = self.scores(mth, q, split)
            ms = (time.perf_counter() - t0) * 1000
            top = np.argpartition(-s, 64)[:64]
            top = top[np.argsort(-s[top], kind="stable")]
            xy = a["db_xy"][top]
            far = np.linalg.norm(xy - xy[0], axis=1) > AMBIGUITY_M
            rival = float(s[top[far.argmax()]]) if far.any() else float(s[top[-1]])
            res = {
                "label": LABELS.get(mth, mth),
                "top": [{"db_index": int(i), "xy": a["db_xy"][i].tolist(), "heading": int(a["db_head"][i]),
                         "block": a["blocks"][int(a["db_block"][i])]["id"], "score": float(s[i]),
                         "error_m": float(np.linalg.norm(a["db_xy"][i] - true_xy)),
                         "profile": np.round(a["db_X"][i], 2).tolist()} for i in top[:k]],
                "margin": float(s[top[0]] - rival) / (abs(float(s[top[0]])) + 1e-9) if mth not in HIGHER_BETTER
                          else float(s[top[0]] - rival),
                "runtime_ms": ms,
            }
            res["error_m"] = res["top"][0]["error_m"]
            res["hit"] = res["error_m"] <= self.tol
            if mth in maps:
                res["map"] = self.similarity_map(s, split, true_block)
            out["results"][mth] = res
        return out

    # ---------------- long flights (any start, heading and length) ----------------
    def condition_params(self, condition: str | None) -> dict:
        """degrade() arguments for a named test condition, exactly as src/noise.py built the evaluation sets."""
        n = self.cfg.get("noise", {})
        base = float(n.get("bias_drift_base_sigma_m", 2.0))
        if condition in (None, "", "clean"):
            return {}
        if condition == "combined":
            comb = n.get("combined", {"sigma": 5.0, "bias": 5.0, "drift": 5.0, "keep": 0.5})
            return {k: float(comb[k]) for k in ("sigma", "bias", "drift", "keep")}
        for pre, build in (("sigma", lambda v: {"sigma": v}), ("keep", lambda v: {"keep": v / 100}),
                           ("bias", lambda v: {"sigma": base, "bias": v}), ("drift", lambda v: {"sigma": base, "drift": v})):
            if condition.startswith(pre) and condition[len(pre):].isdigit():
                return build(float(condition[len(pre):]))
        raise KeyError(f"unknown condition '{condition}'")

    def _dir(self, heading: int) -> tuple[float, float]:
        th = HEADINGS[heading % len(HEADINGS)]
        s, c = np.sin(th), np.cos(th)
        return (0.0 if abs(s) < 1e-12 else float(s)), (0.0 if abs(c) < 1e-12 else float(c))

    def flight_room(self, row: float, col: float, heading: int) -> dict:
        """Longest straight flight from (row, col) on this heading that the test database can localise.

        The database holds 3.8 km profiles whose start lies in a test block's [MARGIN, size - MARGIN) region, on all
        8 headings. A 3.8 km piece of a flight can be matched if its start lies there (read forwards) or its end does
        (read backwards: the same ground seen from the other end). So a flight may begin up to one piece-length
        before that region and run until its last piece starts at the region's far edge: about 21 km across a block.
        """
        size = int(self.cfg["splits"]["block_size_px"])
        margin = int(np.ceil((N_SAMPLES - 1) * SP)) + 2
        L = (N_SAMPLES - 1) * SP
        s, c = self._dir(heading)
        for b in self.split_arrays("test")["blocks"]:
            lo_r, hi_r = b["row"] + margin, b["row"] + size - margin - 1e-6
            lo_c, hi_c = b["col"] + margin, b["col"] + size - margin - 1e-6
            t_lo, t_hi, ok = -np.inf, np.inf, True  # piece-start offsets t (px) whose start lies in the region
            for p, v, lo, hi in ((row, s, lo_r, hi_r), (col, c, lo_c, hi_c)):
                if v == 0:
                    ok &= lo <= p <= hi
                else:
                    t1, t2 = (lo - p) / v, (hi - p) / v
                    t_lo, t_hi = max(t_lo, min(t1, t2)), min(t_hi, max(t1, t2))
            # every piece start t in [0, D] must satisfy start-in-region (t in [t_lo, t_hi]) or end-in-region
            # (t in [t_lo - L, t_hi - L]); the union is [t_lo - L, t_hi], so 0 must be in it and D = t_hi
            if ok and t_lo <= t_hi and t_lo - L <= 0 <= t_hi:
                return {"block": b["id"], "max_km": round(float((t_hi + L) * self.px) / 1000, 2)}
        return {"block": None, "max_km": 0.0}

    def flight(self, row: float, col: float, heading: int, length_km: float, condition: str | None,
               seed: int = 0, methods: list[str] | None = None) -> dict:
        """Fly a straight line of any length, measure it, and localise it.

        The measured profile is cut into overlapping 64-sample pieces (the model's fixed input). Each piece is scored
        against every database profile, read forwards and backwards; every score votes for the flight start and
        heading it implies. Votes are z-scored per piece and summed on the 120 m database grid (with a one-cell
        tolerance), so only a start that all pieces agree on wins. One piece = ordinary single-profile matching.
        """
        split = "test"
        a = self.split_arrays(split)
        room = self.flight_room(row, col, heading)
        if room["block"] is None:
            raise ValueError("start is outside the test areas")
        spacing = SP * self.px
        S = max(N_SAMPLES, int(round(length_km * 1000 / spacing)) + 1)
        if (S - 1) * spacing / 1000 > room["max_km"] + 1e-6:
            raise ValueError(f"flight leaves the test area: at most {room['max_km']:.1f} km from here on this heading")
        s, c = self._dir(heading)
        i = np.arange(S) * SP
        clean = map_coordinates(self.dem, np.stack([row + i * s, col + i * c]), order=1, mode="constant", cval=np.nan)
        if not np.isfinite(clean).all():
            raise ValueError("flight crosses missing terrain data")
        params = self.condition_params(condition)
        if "drift" in params:  # same drift per kilometre as in the 3.8 km evaluation
            params["drift"] *= (S - 1) / (N_SAMPLES - 1)
        meas = degrade(clean[None, :].astype(np.float32), seed=int(seed), **params)[0][0] if params else clean.astype(np.float32)

        k = int(np.ceil((S - 1) / (N_SAMPLES - 1)))
        offs = [0] if k == 1 else [int(v) for v in np.round(np.linspace(0, S - N_SAMPLES, k))]
        true_xy = np.array([row * self.px, col * self.px])
        methods = methods or (list(BASELINES) + [f"cnn_{r}" for r in self.available_models()])
        nh = len(HEADINGS)
        dirs = np.array([self._dir(h) for h in range(nh)])
        db_px = a["db_xy"] / self.px
        heads = a["db_head"].astype(int)
        rev_heads = (heads + nh // 2) % nh
        # vote grid covers only the test blocks' bounding box (in database-grid cells)
        b0 = np.array([min(b["row"] for b in a["blocks"]), min(b["col"] for b in a["blocks"])]) - N_SAMPLES * SP
        b1 = np.array([max(b["row"] for b in a["blocks"]), max(b["col"] for b in a["blocks"])]) + int(self.cfg["splits"]["block_size_px"])
        org = np.floor(b0 / self.stride).astype(int)
        gh, gw = (np.ceil(b1 / self.stride).astype(int) - org + 1)

        def vote(grid, sc, fh, shift, mu, sd):
            z = ((sc - mu) / sd).astype(np.float32)
            cell = np.rint((db_px - shift * SP * dirs[fh]) / self.stride).astype(int) - org
            ok = (cell[:, 0] >= 0) & (cell[:, 0] < gh) & (cell[:, 1] >= 0) & (cell[:, 1] < gw)
            np.maximum.at(grid, (fh[ok], cell[ok, 0], cell[ok, 1]), z[ok])

        def to_xy(h, gi, gj):
            return (np.array([gi, gj]) + org) * self.stride * self.px, int(h)

        out = {"start": [float(row), float(col)], "heading": int(heading), "samples": S,
               "length_km": round((S - 1) * spacing / 1000, 2), "pieces": offs, "condition": condition,
               "clean": np.round(clean, 2).tolist(), "measured": np.round(meas, 2).tolist(),
               "true_xy": true_xy.tolist(), "max_km": room["max_km"], "results": {}}
        for mth in methods:
            t0 = time.perf_counter()
            raw_total = blur_total = first = None
            for j, o in enumerate(offs):
                seg = meas[o:o + N_SAMPLES]
                grid = np.full((nh, gh, gw), -np.inf, np.float32)
                fw, bw = self.scores(mth, seg, split), self.scores(mth, seg[::-1].copy(), split)
                mu, sd = float(fw.mean()), float(fw.std()) + 1e-9  # one scale for both readings, so they compete fairly
                vote(grid, fw, heads, o, mu, sd)                          # read forwards
                vote(grid, bw, rev_heads, o + N_SAMPLES - 1, mu, sd)      # read backwards
                if j == 0:
                    first = grid
                raw_total = grid.copy() if raw_total is None else raw_total + grid
                if k > 1:
                    blur = maximum_filter(grid, size=(1, 3, 3), mode="constant", cval=-np.inf)
                    blur_total = blur if blur_total is None else blur_total + blur
            if k == 1:
                est, est_head = to_xy(*np.unravel_index(int(np.argmax(first)), first.shape))
            else:
                # consensus (one-cell tolerance) picks area and heading; the exact cell is the best unblurred sum
                # nearby, or the first piece's best there when no single cell got every piece's vote
                h, gi, gj = np.unravel_index(int(np.argmax(blur_total)), blur_total.shape)
                r0, c0 = max(gi - 1, 0), max(gj - 1, 0)
                sub = raw_total[h, r0:gi + 2, c0:gj + 2]
                if not np.isfinite(sub).any():
                    sub = first[h, r0:gi + 2, c0:gj + 2]
                if np.isfinite(sub).any():
                    di, dj = np.unravel_index(int(np.argmax(sub)), sub.shape)
                    gi, gj = r0 + di, c0 + dj
                est, est_head = to_xy(h, gi, gj)
            f_xy, _ = to_xy(*np.unravel_index(int(np.argmax(first)), first.shape))
            err = float(np.linalg.norm(est - true_xy))
            first_err = float(np.linalg.norm(f_xy - true_xy))
            out["results"][mth] = {
                "label": LABELS.get(mth, mth), "xy": est.tolist(), "heading": est_head,
                "error_m": err, "hit": err <= self.tol,
                "first_xy": f_xy.tolist(), "first_error_m": first_err, "first_hit": first_err <= self.tol,
                "runtime_ms": (time.perf_counter() - t0) * 1000,
            }
        return out

    @staticmethod
    def _terrain_class(r: float, t) -> str:
        return "flat" if r <= t[0] else "moderate" if r <= t[1] else "rugged"

    def query_index(self, split: str) -> dict:
        a = self.split_arrays(split)
        return {"xy": np.round(a["q_xy"], 1).tolist(), "heading": a["q_head"].tolist(),
                "block": [a["blocks"][int(b)]["id"] for b in a["q_block"]],
                "roughness": np.round(a["rough"], 2).tolist(), "tertiles": a["tertiles"].tolist()}

    # ---------------- results ----------------
    def results_table(self) -> dict:
        frames = []
        for f in ("baseline_val.csv", "baseline_test.csv", "cnn_val.csv", "cnn_test.csv"):
            p = self.results / f
            if p.is_file():
                frames.append(pd.read_csv(p))
        df = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()
        abl = [pd.read_csv(self.results / f) for f in ("ablation_val.csv", "ablation_test.csv") if (self.results / f).is_file()]
        clean = lambda d: json.loads(d.replace({np.nan: None}).to_json(orient="records"))
        return {"rows": clean(df) if len(df) else [], "ablations": clean(pd.concat(abl)) if abl else [],
                "labels": LABELS}

    def training(self) -> dict:
        out = {}
        for d in sorted(runs_dir().iterdir()) if runs_dir().is_dir() else []:
            if not (d / "history.csv").is_file():
                continue
            hist = pd.read_csv(d / "history.csv")
            cfg = json.loads((d / "config.json").read_text())
            summ = json.loads((d / "summary.json").read_text()) if (d / "summary.json").is_file() else {}
            out[d.name] = {"history": json.loads(hist.to_json(orient="records")), "config": cfg, "summary": summ}
        return out

    def predictions(self, split: str, condition: str) -> dict:
        """Per-query top-1 errors and ambiguity margins of every method for one condition."""
        out = {}
        pdir = self.results / "predictions"
        for mth in list(BASELINES) + [f"cnn_{r}" for r in CNN_RUNS]:
            p = pdir / f"{split}_{mth}.npz"
            if not p.is_file():
                continue
            z = np.load(p)
            for alg in {k.split("|")[0] for k in z.files}:
                if f"{alg}|{condition}|err" in z.files:
                    out[alg] = {"err": np.round(z[f"{alg}|{condition}|err"], 1).tolist(),
                                "margin": np.round(z[f"{alg}|{condition}|margin"], 5).tolist()}
        return out

    def embedding_projection(self) -> dict | None:
        p = self.results / "embedding_projection.json"
        return json.loads(p.read_text()) if p.is_file() else None
