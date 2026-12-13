"""1D-CNN terrain-profile encoder, on-the-fly GPU profile sampling and measurement-error augmentation.

Everything here is shared by training (src/train.py), evaluation (src/evaluate_cnn.py) and the
application backend (server/). Profiles are sampled exactly like src/trajectories.py
(64 samples, 60 m spacing, 8 discrete headings, bilinear interpolation) but on the fly, so the
encoder sees an effectively unlimited stream of training locations from the six training blocks.
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

try:
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:  # imported as src.cnn_utils
    from src.dem_utils import PROJECT_ROOT, load_project_config

_CFG = load_project_config()
_PROF = _CFG["profile"]
PX = float(_CFG["dem"]["resolution_m"])                 # 30 m pixels
N_SAMPLES = int(_PROF["length_samples"])               # 64
SP = float(_PROF["sample_spacing_m"]) / PX             # 2 px between samples
N_HEAD = int(_PROF["num_reference_headings"])          # 8
MARGIN = int(math.ceil((N_SAMPLES - 1) * SP)) + 2      # 128 px, identical to trajectories.py
AMP_SCALE_M = 50.0                                     # fixed amplitude scale for the input channel


def get_device(prefer: str | None = None) -> torch.device:
    if prefer:
        return torch.device(prefer)
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def seed_everything(seed: int) -> None:
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)


# --------------------------------------------------------------------------------------------
# Input representation
# --------------------------------------------------------------------------------------------

def profile_features(x: torch.Tensor, mode: str = "dual") -> torch.Tensor:
    """Map raw elevation profiles (B, 64) in metres to network input (B, C, 64).

    Both channels are demeaned, so the representation is invariant to a constant altitude bias.
    - "amp":   demeaned / 50 m (keeps absolute relief amplitude)
    - "shape": demeaned / per-profile std (relief shape only; flat-terrain detail is amplified)
    - "dual":  both channels stacked (default)
    - "tri":   dual + a constant channel holding the profile's mean altitude / 250 m. NOT bias-invariant
               by construction; the network learns how much to trust absolute altitude from bias augmentation.
    """
    mean = x.mean(dim=1, keepdim=True)
    xc = x - mean
    amp = xc / AMP_SCALE_M
    if mode == "amp":
        return amp[:, None, :]
    shape = xc / (xc.std(dim=1, keepdim=True) + 1.0)
    if mode == "shape":
        return shape[:, None, :]
    if mode == "dual":
        return torch.stack([amp, shape], dim=1)
    if mode == "tri":
        return torch.stack([amp, shape, (mean / ALT_SCALE_M).expand_as(amp)], dim=1)
    raise ValueError(f"Unknown feature mode '{mode}'")


ALT_SCALE_M = 250.0


def n_channels(mode: str) -> int:
    return {"dual": 2, "tri": 3}.get(mode, 1)


# --------------------------------------------------------------------------------------------
# Encoder
# --------------------------------------------------------------------------------------------

class ConvBlock(nn.Module):
    def __init__(self, c_in: int, c_out: int, k: int, stride: int = 1):
        super().__init__()
        self.conv = nn.Conv1d(c_in, c_out, k, stride=stride, padding=k // 2, bias=False)
        self.bn = nn.BatchNorm1d(c_out)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return F.gelu(self.bn(self.conv(x)))


class ResBlock(nn.Module):
    def __init__(self, c: int, k: int = 3):
        super().__init__()
        self.a = ConvBlock(c, c, k)
        self.b = nn.Sequential(nn.Conv1d(c, c, k, padding=k // 2, bias=False), nn.BatchNorm1d(c))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return F.gelu(x + self.b(self.a(x)))


class TerrainEncoder(nn.Module):
    """Lightweight 1D CNN: (B, C, 64) -> L2-normalised (B, emb_dim) embedding.

    Spatial resolution is reduced 64 -> 32 -> 16 -> 8 and the final map is flattened (not globally
    pooled), so the embedding keeps where along the track each relief feature occurs.
    """

    def __init__(self, in_ch: int = 2, emb_dim: int = 64, width: int = 32):
        super().__init__()
        w = width
        self.stem = ConvBlock(in_ch, w, 7)
        self.stage1 = nn.Sequential(ConvBlock(w, 2 * w, 5, stride=2), ResBlock(2 * w))          # 32
        self.stage2 = nn.Sequential(ConvBlock(2 * w, 4 * w, 5, stride=2), ResBlock(4 * w))      # 16
        self.stage3 = nn.Sequential(ConvBlock(4 * w, 4 * w, 3, stride=2), ResBlock(4 * w))      # 8
        self.head = nn.Sequential(
            nn.Flatten(),
            nn.Linear(4 * w * (N_SAMPLES // 8), 256),
            nn.BatchNorm1d(256),
            nn.GELU(),
            nn.Linear(256, emb_dim),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        z = self.head(self.stage3(self.stage2(self.stage1(self.stem(x)))))
        return F.normalize(z, dim=1)


def count_parameters(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters())


# --------------------------------------------------------------------------------------------
# On-the-fly profile sampling (GPU, bilinear, identical geometry to trajectories.py)
# --------------------------------------------------------------------------------------------

class BlockSampler:
    """Samples straight-line 64-point profiles from a stack of equally sized DEM blocks."""

    def __init__(self, blocks: list[np.ndarray], device: torch.device):
        sizes = {b.shape for b in blocks}
        if len(sizes) != 1:
            raise ValueError(f"Blocks must share one shape, got {sizes}")
        self.H, self.W = blocks[0].shape
        self.n_blocks = len(blocks)
        self.device = device
        self.dem = torch.from_numpy(np.stack(blocks).astype(np.float32)).to(device)   # (nb, H, W), NaN = invalid
        self.flat = self.dem.reshape(-1)
        self.i = torch.arange(N_SAMPLES, device=device, dtype=torch.float32) * SP
        ang = torch.arange(N_HEAD, device=device, dtype=torch.float64) * 2 * math.pi / N_HEAD
        sin, cos = torch.sin(ang), torch.cos(ang)
        sin = torch.where(sin.abs() < 1e-12, torch.zeros_like(sin), sin)
        cos = torch.where(cos.abs() < 1e-12, torch.zeros_like(cos), cos)
        self.sin, self.cos = sin.float(), cos.float()
        self.lo, self.hi = float(MARGIN), float(self.H - MARGIN)

    def profiles(self, b: torch.Tensor, r: torch.Tensor, c: torch.Tensor, h: torch.Tensor) -> torch.Tensor:
        """Bilinear elevation profiles for block index b, start (r, c) in px, heading index h."""
        rr = r[:, None] + self.i[None, :] * self.sin[h][:, None]
        cc = c[:, None] + self.i[None, :] * self.cos[h][:, None]
        r0 = rr.floor().clamp(0, self.H - 2)
        c0 = cc.floor().clamp(0, self.W - 2)
        fr, fc = rr - r0, cc - c0
        base = b[:, None] * (self.H * self.W) + r0.long() * self.W + c0.long()
        v00 = self.flat[base]
        v01 = self.flat[base + 1]
        v10 = self.flat[base + self.W]
        v11 = self.flat[base + self.W + 1]
        return (v00 * (1 - fr) * (1 - fc) + v01 * (1 - fr) * fc + v10 * fr * (1 - fc) + v11 * fr * fc)

    def random_starts(self, n: int, gen: torch.Generator):
        d = self.device
        b = torch.randint(0, self.n_blocks, (n,), device=d, generator=gen)
        r = self.lo + (self.hi - self.lo) * torch.rand(n, device=d, generator=gen)
        c = self.lo + (self.hi - self.lo) * torch.rand(n, device=d, generator=gen)
        h = torch.randint(0, N_HEAD, (n,), device=d, generator=gen)
        return b, r, c, h

    def clamp_start(self, x: torch.Tensor) -> torch.Tensor:
        return x.clamp(self.lo, self.hi - 1e-3)


# --------------------------------------------------------------------------------------------
# Measurement-error augmentation (batched GPU re-implementation of src/noise.py)
# --------------------------------------------------------------------------------------------

@dataclass
class AugConfig:
    p_noise: float = 0.9
    sigma_max: float = 25.0
    p_bias: float = 0.5
    bias_max: float = 25.0
    p_drift: float = 0.5
    drift_max: float = 25.0
    p_sparse: float = 0.5
    keep_min: float = 0.2

    @classmethod
    def preset(cls, name: str) -> "AugConfig":
        if name == "full":
            return cls()
        if name == "noise_only":
            return cls(p_bias=0.0, p_drift=0.0, p_sparse=0.0)
        if name == "none":
            return cls(p_noise=0.0, p_bias=0.0, p_drift=0.0, p_sparse=0.0)
        raise ValueError(f"Unknown augmentation preset '{name}'")


def sparsify_interp(x: torch.Tensor, keep: torch.Tensor, gen: torch.Generator) -> torch.Tensor:
    """Keep a random fraction `keep` (per row) of samples, endpoints always kept, and linearly
    interpolate the rest -- the batched equivalent of noise.sparsify."""
    B, n = x.shape
    d = x.device
    u = torch.rand(B, n, device=d, generator=gen)
    u[:, 0] = -1.0
    u[:, -1] = -1.0
    k = torch.clamp((keep * n).round().long(), min=2)
    rank = u.argsort(dim=1).argsort(dim=1)                     # 0 = smallest; endpoints get 0 and 1
    mask = rank < k[:, None]
    idx = torch.arange(n, device=d).expand(B, n)
    prev = torch.where(mask, idx, torch.full_like(idx, -1)).cummax(dim=1).values
    nxt = torch.where(mask, idx, torch.full_like(idx, n)).flip(1).cummin(dim=1).values.flip(1)
    xp = x.gather(1, prev.clamp(0, n - 1))
    xn = x.gather(1, nxt.clamp(0, n - 1))
    span = (nxt - prev).clamp(min=1).float()
    t = (idx - prev).float() / span
    out = xp + (xn - xp) * t
    return torch.where(mask, x, out)


def augment(x: torch.Tensor, cfg: AugConfig, gen: torch.Generator) -> torch.Tensor:
    """Apply random Gaussian noise, constant bias, linear drift and sparsification per profile."""
    B, n = x.shape
    d = x.device

    def coin(p: float) -> torch.Tensor:
        return (torch.rand(B, 1, device=d, generator=gen) < p).float()

    def u(maxv: float) -> torch.Tensor:
        return torch.rand(B, 1, device=d, generator=gen) * maxv

    y = x
    if cfg.p_noise > 0:
        y = y + coin(cfg.p_noise) * u(cfg.sigma_max) * torch.randn(B, n, device=d, generator=gen)
    if cfg.p_bias > 0:
        y = y + coin(cfg.p_bias) * u(cfg.bias_max) * torch.randn(B, 1, device=d, generator=gen)
    if cfg.p_drift > 0:
        t = torch.linspace(0, 1, n, device=d)[None, :]
        y = y + coin(cfg.p_drift) * u(cfg.drift_max) * torch.randn(B, 1, device=d, generator=gen) * t
    if cfg.p_sparse > 0:
        keep = cfg.keep_min + (1 - cfg.keep_min) * torch.rand(B, device=d, generator=gen)
        apply = torch.rand(B, device=d, generator=gen) < cfg.p_sparse
        keep = torch.where(apply, keep, torch.ones_like(keep))
        y = sparsify_interp(y, keep, gen)
    return y


# --------------------------------------------------------------------------------------------
# Losses
# --------------------------------------------------------------------------------------------

def symmetric_info_nce(z1: torch.Tensor, z2: torch.Tensor, tau: float, false_neg: torch.Tensor | None = None) -> torch.Tensor:
    """Symmetric InfoNCE over in-batch negatives. `false_neg` (B, B, bool) masks off-diagonal pairs
    that are actually the same place (they must not be pushed apart)."""
    logits = z1 @ z2.T / tau
    if false_neg is not None:
        logits = logits.masked_fill(false_neg, float("-inf"))
    target = torch.arange(len(z1), device=z1.device)
    return 0.5 * (F.cross_entropy(logits, target) + F.cross_entropy(logits.T, target))


class CosineClassifier(nn.Module):
    """Normalised-softmax classifier (cosine logits with fixed scale) for location-cell labels."""

    def __init__(self, emb_dim: int, n_classes: int, scale: float = 30.0, margin: float = 0.1):
        super().__init__()
        self.W = nn.Parameter(torch.randn(n_classes, emb_dim) * 0.01)
        self.scale, self.margin = scale, margin

    def forward(self, z: torch.Tensor, y: torch.Tensor) -> torch.Tensor:
        cos = z @ F.normalize(self.W, dim=1).T
        cos = cos - self.margin * F.one_hot(y, cos.shape[1]).float()   # additive margin (CosFace)
        return F.cross_entropy(self.scale * cos, y)


# --------------------------------------------------------------------------------------------
# Configuration, checkpoints and batched embedding
# --------------------------------------------------------------------------------------------

@dataclass
class TrainConfig:
    name: str = "contrastive"
    objective: str = "contrastive"          # "contrastive" | "supervised"
    features: str = "dual"
    emb_dim: int = 64
    width: int = 32
    aug: str = "full"
    batch: str = "local"                    # "local" (hard-negative groups) | "random"
    batch_size: int = 1024
    group_size: int = 8
    group_radius_px: float = 50.0           # members of a group lie within +-1.5 km
    pos_jitter_px: float = 2.0              # positive view shifted by up to +-60 m
    false_neg_px: float = 5.0               # same heading & < 150 m apart -> not a negative
    tau: float = 0.1
    cell_m: float = 500.0
    steps: int = 15000
    lr: float = 2e-3
    weight_decay: float = 1e-4
    warmup: int = 500
    eval_every: int = 1000
    eval_queries: int = 1000
    seed: int = 42
    extra: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return asdict(self)


def build_encoder(cfg: TrainConfig | dict) -> TerrainEncoder:
    c = cfg if isinstance(cfg, dict) else cfg.to_dict()
    return TerrainEncoder(in_ch=n_channels(c["features"]), emb_dim=c["emb_dim"], width=c["width"])


def load_checkpoint(path, device: torch.device | str = "cpu") -> tuple[TerrainEncoder, dict]:
    ck = torch.load(path, map_location=device, weights_only=False)
    model = build_encoder(ck["config"])
    model.load_state_dict(ck["encoder"])
    model.to(device).eval()
    return model, ck


@torch.no_grad()
def embed(model: TerrainEncoder, X: np.ndarray | torch.Tensor, features: str, device: torch.device,
          batch: int = 16384) -> torch.Tensor:
    """Embed raw elevation profiles (N, 64) -> (N, emb_dim) float32 on `device`."""
    model.eval()
    out = []
    for i in range(0, len(X), batch):
        xb = X[i:i + batch]
        xb = torch.as_tensor(np.asarray(xb) if not torch.is_tensor(xb) else xb, dtype=torch.float32, device=device)
        out.append(model(profile_features(xb, features)))
    return torch.cat(out)


@torch.no_grad()
def cosine_topk(q: torch.Tensor, db: torch.Tensor, k: int = 5, chunk: int = 1024) -> tuple[np.ndarray, np.ndarray]:
    idx, sc = [], []
    for i in range(0, len(q), chunk):
        s = q[i:i + chunk] @ db.T
        v, j = s.topk(k, dim=1)
        idx.append(j.cpu())
        sc.append(v.cpu())
    return torch.cat(idx).numpy(), torch.cat(sc).numpy()


def runs_dir():
    p = PROJECT_ROOT / "results" / "runs"
    p.mkdir(parents=True, exist_ok=True)
    return p
