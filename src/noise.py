"""Noise, bias, drift, and sparsification simulation with independent validation/test seeds."""

import numpy as np

try:
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config


def add_gaussian(X: np.ndarray, sigma: float, rng: np.random.Generator) -> np.ndarray:
    return X + rng.normal(0, sigma, X.shape).astype("float32") if sigma > 0 else X


def add_bias(X: np.ndarray, bias_std: float, rng: np.random.Generator) -> np.ndarray:
    """Constant altitude offset per profile (barometric / calibration error)."""
    if bias_std <= 0:
        return X
    return X + rng.normal(0, bias_std, (len(X), 1)).astype("float32")


def add_drift(X: np.ndarray, drift_m: float, rng: np.random.Generator) -> np.ndarray:
    """Linear drift: each profile gets a ramp whose total change is ~N(0, drift_m)."""
    if drift_m <= 0:
        return X
    t = np.linspace(0, 1, X.shape[1], dtype="float32")[None, :]
    return X + rng.normal(0, drift_m, (len(X), 1)).astype("float32") * t


def sparsify(X: np.ndarray, keep_frac: float, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Keep a random subset of samples (endpoints always kept); linearly interpolate the rest
    so the input length stays fixed. Returns (X_out, mask) where mask=1 for kept samples."""
    n = X.shape[1]
    mask = np.ones(X.shape, dtype="float32")
    if keep_frac >= 1.0:
        return X, mask
    k = max(2, int(round(keep_frac * n)))
    out = np.empty_like(X)
    grid = np.arange(n)
    for i in range(len(X)):
        inner = rng.choice(np.arange(1, n - 1), size=k - 2, replace=False)
        keep = np.sort(np.concatenate([[0], inner, [n - 1]]))
        out[i] = np.interp(grid, keep, X[i, keep])
        mask[i] = 0
        mask[i, keep] = 1
    return out, mask


def degrade(
    X: np.ndarray,
    sigma: float = 0.0,
    bias: float = 0.0,
    drift: float = 0.0,
    keep: float = 1.0,
    seed: int = 0,
) -> tuple[np.ndarray, np.ndarray]:
    """One entry point for all error sources. Same seed gives the same noisy result."""
    rng = np.random.default_rng(seed)
    Y = add_gaussian(X, sigma, rng)
    Y = add_bias(Y, bias, rng)
    Y = add_drift(Y, drift, rng)
    Y, mask = sparsify(Y, keep, rng)
    return Y.astype("float32"), mask


# --- Fixed test conditions (defaults, overridden from project_config.json in main) ---
_CFG = load_project_config()
_NOISE_CFG = _CFG.get("noise", {})
SIGMAS = list(_NOISE_CFG.get("sigmas_m", [0, 1, 2, 5, 10, 20]))
KEEPS = list(_NOISE_CFG.get("keep_fractions", [1.0, 0.75, 0.5, 0.25]))
BIASES = list(_NOISE_CFG.get("biases_m", [0, 5, 20]))
DRIFTS = list(_NOISE_CFG.get("drifts_m", [0, 5, 20]))


def main() -> None:
    cfg = load_project_config()
    name = cfg["main_dataset"]
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    dataset_path = proc_dir / f"{name}_dataset.npz"
    if not dataset_path.is_file():
        raise FileNotFoundError(f"Trajectory dataset not found: {dataset_path}")

    ncfg = cfg.get("noise", {})
    sigmas = list(ncfg.get("sigmas_m", SIGMAS))
    keeps = list(ncfg.get("keep_fractions", KEEPS))
    biases = list(ncfg.get("biases_m", BIASES))
    drifts = list(ncfg.get("drifts_m", DRIFTS))
    base_sigma = float(ncfg.get("bias_drift_base_sigma_m", 2.0))
    comb = ncfg.get("combined", {"sigma": 5.0, "bias": 5.0, "drift": 5.0, "keep": 0.5})
    base_seeds = ncfg.get("base_seeds", {"sigma": 100, "keep": 200, "bias": 310, "drift": 400, "combined": 500})
    offsets = ncfg.get("split_seed_offsets", {"val": 0, "test": 1000})

    if int(offsets["val"]) == int(offsets["test"]):
        raise ValueError("Validation and test noise seed offsets must be distinct.")

    d = np.load(dataset_path)
    out = {}
    used_seeds = {}
    for split in ("val", "test"):
        off = int(offsets[split])
        X = d[f"{split}_q_X"]
        out[f"{split}_clean"] = X
        for s in sigmas:
            seed = off + int(base_seeds["sigma"]) + int(s)
            used_seeds[f"{split}_sigma{s}"] = seed
            out[f"{split}_sigma{s}"], _ = degrade(X, sigma=s, seed=seed)
        for k in keeps:
            pct = int(round(k * 100))
            seed = off + int(base_seeds["keep"]) + pct
            used_seeds[f"{split}_keep{pct}"] = seed
            out[f"{split}_keep{pct}"], _ = degrade(X, keep=k, seed=seed)
        for b in biases:
            seed = off + int(base_seeds["bias"]) + int(b)
            used_seeds[f"{split}_bias{b}"] = seed
            out[f"{split}_bias{b}"], _ = degrade(X, sigma=base_sigma, bias=b, seed=seed)
        for dr in drifts:
            seed = off + int(base_seeds["drift"]) + int(dr)
            used_seeds[f"{split}_drift{dr}"] = seed
            out[f"{split}_drift{dr}"], _ = degrade(X, sigma=base_sigma, drift=dr, seed=seed)
        seed = off + int(base_seeds["combined"])
        used_seeds[f"{split}_combined"] = seed
        out[f"{split}_combined"], _ = degrade(
            X,
            sigma=float(comb["sigma"]),
            bias=float(comb["bias"]),
            drift=float(comb["drift"]),
            keep=float(comb["keep"]),
            seed=seed,
        )

    assert len(set(used_seeds.values())) == len(used_seeds), "Duplicate noise seeds detected across conditions!"
    out_path = proc_dir / f"{name}_conditions.npz"
    np.savez(out_path, **out)

    # Sanity summary
    X = d["test_q_X"]
    sig_std = X.std(1)
    print(f"Saved {out_path} (keys={len(out)}, val_offset={offsets['val']}, test_offset={offsets['test']})")
    print("Signal std p10/p50/p90:", np.percentile(sig_std, [10, 50, 90]).round(1))
    for s in sigmas:
        Y = out[f"test_sigma{s}"]
        rmse = np.sqrt(((Y - X) ** 2).mean())
        print(f"sigma={s:2d}  actual noise RMSE={rmse:5.2f} m   median SNR={np.median(sig_std / max(rmse, 1e-6)):.1f}")


if __name__ == "__main__":
    main()
