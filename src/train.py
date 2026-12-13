"""Train the terrain-profile encoders.

    python src/train.py --preset contrastive        # main model: symmetric InfoNCE
    python src/train.py --preset supervised         # baseline CNN: cross-entropy over 500 m cells
    python src/train.py --preset all                # main models + every ablation

Training profiles are drawn on the fly from the six training blocks only. Model selection uses the
validation split (first `eval_queries` queries of four conditions); the test split is never touched
here. Each run writes results/runs/<name>/{model.pt, history.csv, config.json}.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import time
from dataclasses import replace

import numpy as np
import torch

try:
    from cnn_utils import (AugConfig, BlockSampler, CosineClassifier, N_HEAD, PX, TrainConfig, augment, build_encoder,
                           cosine_topk, count_parameters, embed, get_device, profile_features, runs_dir,
                           seed_everything, symmetric_info_nce)
    from dem_utils import PROJECT_ROOT, load_project_config
    from trajectories import load_blocks
except ImportError:
    from src.cnn_utils import (AugConfig, BlockSampler, CosineClassifier, N_HEAD, PX, TrainConfig, augment,
                               build_encoder, cosine_topk, count_parameters, embed, get_device, profile_features,
                               runs_dir, seed_everything, symmetric_info_nce)
    from src.dem_utils import PROJECT_ROOT, load_project_config
    from src.trajectories import load_blocks

EVAL_CONDITIONS = ("clean", "sigma10", "keep25", "combined")

PRESETS: dict[str, TrainConfig] = {
    "contrastive": TrainConfig(name="contrastive", objective="contrastive"),
    "supervised": TrainConfig(name="supervised", objective="supervised", batch="random"),
    # --- absolute-altitude variants (third input channel = mean altitude, learned robustness to bias) ---
    "contrastive_alt": TrainConfig(name="contrastive_alt", features="tri"),
    "supervised_alt": TrainConfig(name="supervised_alt", objective="supervised", batch="random", features="tri"),
    # --- ablations (each changes exactly one factor of the main contrastive model) ---
    "abl_random_batch": TrainConfig(name="abl_random_batch", batch="random"),
    "abl_no_false_neg_mask": TrainConfig(name="abl_no_false_neg_mask", false_neg_px=0.0),
    "abl_aug_noise_only": TrainConfig(name="abl_aug_noise_only", aug="noise_only"),
    "abl_aug_none": TrainConfig(name="abl_aug_none", aug="none"),
    "abl_feat_amp": TrainConfig(name="abl_feat_amp", features="amp"),
    "abl_feat_shape": TrainConfig(name="abl_feat_shape", features="shape"),
    "abl_tau_005": TrainConfig(name="abl_tau_005", tau=0.05),
    "abl_tau_02": TrainConfig(name="abl_tau_02", tau=0.2),
    "abl_emb32": TrainConfig(name="abl_emb32", emb_dim=32),
    "abl_emb128": TrainConfig(name="abl_emb128", emb_dim=128),
    "abl_sup_cell250": TrainConfig(name="abl_sup_cell250", objective="supervised", batch="random", cell_m=250.0),
}
MAIN = ("supervised", "contrastive", "supervised_alt", "contrastive_alt")


class ValidationProbe:
    """Retrieval accuracy on a fixed validation subset, used for checkpoint selection."""

    def __init__(self, cfg: TrainConfig, device: torch.device):
        pcfg = load_project_config()
        proc = PROJECT_ROOT / pcfg["paths"]["processed_data_dir"]
        name = pcfg["main_dataset"]
        d = np.load(proc / f"{name}_dataset.npz")
        c = np.load(proc / f"{name}_conditions.npz")
        n = cfg.eval_queries
        self.db_X = torch.from_numpy(d["val_db_X"]).to(device)
        self.db_xy = d["val_db_xy"]
        self.q_xy = d["val_q_xy"][:n]
        self.queries = {k: c[f"val_{k}"][:n] for k in EVAL_CONDITIONS}
        self.tol = float(pcfg["evaluation"]["localization_tolerance_m"])
        self.device = device

    @torch.no_grad()
    def __call__(self, model, features: str) -> dict:
        db = embed(model, self.db_X, features, self.device)
        out = {}
        for k, Q in self.queries.items():
            idx, _ = cosine_topk(embed(model, Q, features, self.device), db, k=1)
            err = np.linalg.norm(self.db_xy[idx[:, 0]] - self.q_xy, axis=1)
            out[f"val_top1_{k}"] = float((err <= self.tol).mean())
        out["val_top1_mean"] = float(np.mean([out[f"val_top1_{k}"] for k in EVAL_CONDITIONS]))
        return out


def contrastive_batch(s: BlockSampler, cfg: TrainConfig, aug: AugConfig, gen: torch.Generator):
    B = cfg.batch_size
    n = int(B * 1.15)                                   # oversample; NaN-touching profiles are dropped
    d = s.device
    if cfg.batch == "local":
        G = math.ceil(n / cfg.group_size)
        gb, gr, gc, gh = s.random_starts(G, gen)
        rep = lambda t: t.repeat_interleave(cfg.group_size)[:n]
        b = rep(gb)
        R = cfg.group_radius_px
        r = s.clamp_start(rep(gr) + (torch.rand(n, device=d, generator=gen) * 2 - 1) * R)
        c = s.clamp_start(rep(gc) + (torch.rand(n, device=d, generator=gen) * 2 - 1) * R)
        same = torch.rand(n, device=d, generator=gen) < 0.5
        h = torch.where(same, rep(gh), torch.randint(0, N_HEAD, (n,), device=d, generator=gen))
    else:
        b, r, c, h = s.random_starts(n, gen)
    j = cfg.pos_jitter_px
    r2 = s.clamp_start(r + (torch.rand(n, device=d, generator=gen) * 2 - 1) * j)
    c2 = s.clamp_start(c + (torch.rand(n, device=d, generator=gen) * 2 - 1) * j)
    x1 = s.profiles(b, r, c, h)                          # clean reference view (like the database)
    x2 = s.profiles(b, r2, c2, h)                        # shifted + degraded measurement view
    ok = ~(torch.isnan(x1).any(1) | torch.isnan(x2).any(1))
    sel = ok.nonzero().squeeze(1)[:B]
    b, r, c, h, x1, x2 = b[sel], r[sel], c[sel], h[sel], x1[sel], x2[sel]
    x2 = augment(x2, aug, gen)
    fn = None
    if cfg.false_neg_px > 0:
        dist = torch.sqrt((r[:, None] - r[None, :]) ** 2 + (c[:, None] - c[None, :]) ** 2)
        fn = (b[:, None] == b[None, :]) & (h[:, None] == h[None, :]) & (dist < cfg.false_neg_px)
        fn.fill_diagonal_(False)
    return x1, x2, fn


class CellLabeler:
    def __init__(self, s: BlockSampler, cell_m: float):
        self.cell_px = cell_m / PX
        self.lo = s.lo
        self.n = math.ceil((s.hi - s.lo) / self.cell_px)
        self.n_classes = s.n_blocks * self.n * self.n * N_HEAD

    def __call__(self, b, r, c, h):
        cr = ((r - self.lo) / self.cell_px).floor().long().clamp(0, self.n - 1)
        cc = ((c - self.lo) / self.cell_px).floor().long().clamp(0, self.n - 1)
        return ((b * self.n + cr) * self.n + cc) * N_HEAD + h


def supervised_batch(s: BlockSampler, cfg: TrainConfig, aug: AugConfig, labeler: CellLabeler, gen: torch.Generator):
    n = int(cfg.batch_size * 1.15)
    b, r, c, h = s.random_starts(n, gen)
    x = s.profiles(b, r, c, h)
    sel = (~torch.isnan(x).any(1)).nonzero().squeeze(1)[:cfg.batch_size]
    return augment(x[sel], aug, gen), labeler(b[sel], r[sel], c[sel], h[sel])


def lr_at(step: int, cfg: TrainConfig) -> float:
    if step < cfg.warmup:
        return cfg.lr * (step + 1) / cfg.warmup
    t = (step - cfg.warmup) / max(1, cfg.steps - cfg.warmup)
    return cfg.lr * 0.5 * (1 + math.cos(math.pi * t))


def train(cfg: TrainConfig, device: torch.device | None = None, probe: ValidationProbe | None = None,
          verbose: bool = True) -> dict:
    device = device or get_device()
    seed_everything(cfg.seed)
    gen = torch.Generator(device=device).manual_seed(cfg.seed)
    blocks = [b["arr"] for b in load_blocks("train")]
    sampler = BlockSampler(blocks, device)
    aug = AugConfig.preset(cfg.aug)
    model = build_encoder(cfg).to(device)
    params = list(model.parameters())
    head = None
    labeler = None
    if cfg.objective == "supervised":
        labeler = CellLabeler(sampler, cfg.cell_m)
        head = CosineClassifier(cfg.emb_dim, labeler.n_classes).to(device)
        params += list(head.parameters())
    opt = torch.optim.AdamW(params, lr=cfg.lr, weight_decay=cfg.weight_decay)
    probe = probe or ValidationProbe(cfg, device)

    out_dir = runs_dir() / cfg.name
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "config.json").write_text(json.dumps(cfg.to_dict(), indent=2))
    history, best, best_step = [], -1.0, -1
    t0 = time.perf_counter()
    run_loss = 0.0
    for step in range(cfg.steps):
        model.train()
        for g in opt.param_groups:
            g["lr"] = lr_at(step, cfg)
        if cfg.objective == "contrastive":
            x1, x2, fn = contrastive_batch(sampler, cfg, aug, gen)
            z = model(profile_features(torch.cat([x1, x2]), cfg.features))
            loss = symmetric_info_nce(z[: len(x1)], z[len(x1):], cfg.tau, fn)
        else:
            x, y = supervised_batch(sampler, cfg, aug, labeler, gen)
            loss = head(model(profile_features(x, cfg.features)), y)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(params, 5.0)
        opt.step()
        run_loss += loss.item()

        if (step + 1) % cfg.eval_every == 0 or step + 1 == cfg.steps:
            metrics = probe(model, cfg.features)
            row = {"step": step + 1, "train_loss": run_loss / cfg.eval_every, "lr": lr_at(step, cfg),
                   "elapsed_s": time.perf_counter() - t0, **metrics}
            run_loss = 0.0
            history.append(row)
            if metrics["val_top1_mean"] > best:
                best, best_step = metrics["val_top1_mean"], step + 1
                torch.save({"encoder": model.state_dict(), "config": cfg.to_dict(), "step": step + 1,
                            "val": metrics, "n_params": count_parameters(model)}, out_dir / "model.pt")
            if verbose:
                print(f"[{cfg.name}] step {step + 1:6d} loss {row['train_loss']:.4f} "
                      + " ".join(f"{k[9:]}={v:.3f}" for k, v in metrics.items()) + f" ({row['elapsed_s']:.0f}s)",
                      flush=True)

    with (out_dir / "history.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(history[0].keys()))
        w.writeheader()
        w.writerows(history)
    summary = {"name": cfg.name, "best_val_top1_mean": best, "best_step": best_step,
               "train_time_s": time.perf_counter() - t0, "n_params": count_parameters(model)}
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=2))
    return summary


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--preset", nargs="+", default=["contrastive"],
                    help=f"one or more of: all, main, {', '.join(PRESETS)}")
    ap.add_argument("--steps", type=int, default=None, help="override training steps")
    ap.add_argument("--device", default=None)
    ap.add_argument("--skip-existing", action="store_true")
    args = ap.parse_args()

    names: list[str] = []
    for p in args.preset:
        names += list(PRESETS) if p == "all" else list(MAIN) if p == "main" else [p]
    device = get_device(args.device)
    print(f"device={device} runs={names}")
    probe = None
    for n in names:
        cfg = PRESETS[n]
        if args.steps:
            cfg = replace(cfg, steps=args.steps)
        if args.skip_existing and (runs_dir() / n / "summary.json").is_file():
            print(f"skip {n}")
            continue
        probe = probe or ValidationProbe(cfg, device)
        print(json.dumps(train(cfg, device, probe)))


if __name__ == "__main__":
    main()
