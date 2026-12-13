"""Generate Phase 4 research comparison plots from baseline_val.csv and baseline_test.csv."""

from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

try:
    from dem_utils import PROJECT_ROOT, load_project_config
except ImportError:
    from src.dem_utils import PROJECT_ROOT, load_project_config

ALGO_ORDER = ["mse_raw", "mse_demean", "ncc", "mad_demean"]
ALGO_LABELS = {
    "mse_raw": "Raw MSE",
    "mse_demean": "Demeaned MSE",
    "ncc": "NCC",
    "mad_demean": "Demeaned MAD",
}
ALGO_COLORS = {
    "mse_raw": "#1f77b4",
    "mse_demean": "#2ca02c",
    "ncc": "#ff7f0e",
    "mad_demean": "#d62728",
}
ALGO_MARKERS = {
    "mse_raw": "o",
    "mse_demean": "s",
    "ncc": "^",
    "mad_demean": "D",
}
COND_ORDER = [
    "clean",
    "sigma1", "sigma2", "sigma5", "sigma10", "sigma20",
    "keep75", "keep50", "keep25",
    "bias0", "bias5", "bias20",
    "drift0", "drift5", "drift20",
    "combined",
]


def _bar_across_conditions(df_test: pd.DataFrame, metric: str, ylabel: str, title: str, out_path: Path, ylim=None, log_y: bool = False) -> None:
    sub = df_test[df_test["condition"].isin(COND_ORDER)].copy()
    x = np.arange(len(COND_ORDER))
    w = 0.2
    fig, ax = plt.subplots(figsize=(15.5, 5.2))
    for i, algo in enumerate(ALGO_ORDER):
        adf = sub[sub["algorithm"] == algo].set_index("condition").reindex(COND_ORDER)
        ax.bar(x + (i - 1.5) * w, adf[metric].values, width=w, label=ALGO_LABELS[algo], color=ALGO_COLORS[algo], alpha=0.88)
    ax.set_xticks(x)
    ax.set_xticklabels(COND_ORDER, rotation=30, ha="right")
    ax.set_ylabel(ylabel)
    ax.set_title(title)
    if ylim is not None:
        ax.set_ylim(*ylim)
    if log_y:
        ax.set_yscale("log")
    ax.grid(axis="y", alpha=0.3)
    ax.legend(ncol=4, loc="best")
    plt.tight_layout()
    plt.savefig(out_path, dpi=150)
    plt.close(fig)


def plot_clean_comparison(df_val: pd.DataFrame, df_test: pd.DataFrame, out_path: Path) -> None:
    fig, axes = plt.subplots(1, 3, figsize=(15.5, 4.6))
    x = np.arange(len(ALGO_ORDER))
    w = 0.35

    # Panel 1: Clean Top-1 & Top-5 (Test)
    t_clean = df_test[df_test["condition"] == "clean"].set_index("algorithm").reindex(ALGO_ORDER)
    axes[0].bar(x - w / 2, t_clean["top1_accuracy"] * 100, width=w, label="Top-1 (Test)", color="#1f77b4")
    axes[0].bar(x + w / 2, t_clean["top5_accuracy"] * 100, width=w, label="Top-5 (Test)", color="#aec7e8")
    axes[0].set_xticks(x)
    axes[0].set_xticklabels([ALGO_LABELS[a] for a in ALGO_ORDER], rotation=15, ha="right")
    axes[0].set_ylim(85, 104.5)
    axes[0].set_ylabel("Localization Accuracy (%)")
    axes[0].set_title("Clean Retrieval Accuracy (Test, tol=150 m)")
    axes[0].grid(axis="y", alpha=0.3)
    axes[0].legend(loc="upper right")

    # Panel 2: Terrain roughness breakdown (Clean Test)
    w3 = 0.25
    for idx_t, (col, lbl, clr) in enumerate([("top1_flat", "Flat", "#98df8a"), ("top1_moderate", "Moderate", "#2ca02c"), ("top1_rugged", "Rugged", "#005a32")]):
        axes[1].bar(x + (idx_t - 1) * w3, t_clean[col] * 100, width=w3, label=lbl, color=clr)
    axes[1].set_xticks(x)
    axes[1].set_xticklabels([ALGO_LABELS[a] for a in ALGO_ORDER], rotation=15, ha="right")
    axes[1].set_ylim(85, 104.5)
    axes[1].set_ylabel("Top-1 Accuracy (%)")
    axes[1].set_title("Clean Top-1 by Terrain Roughness (Test)")
    axes[1].grid(axis="y", alpha=0.3)
    axes[1].legend(loc="upper right", ncol=3)

    # Panel 3: Average query runtime (ms) across all test conditions
    rt = df_test.groupby("algorithm")["avg_query_runtime_ms"].mean().reindex(ALGO_ORDER)
    bars = axes[2].bar(x, rt.values, width=0.5, color=[ALGO_COLORS[a] for a in ALGO_ORDER], alpha=0.88)
    for bar, val in zip(bars, rt.values):
        axes[2].text(bar.get_x() + bar.get_width() / 2, val + 0.12, f"{val:.2f} ms", ha="center", va="bottom", fontsize=9)
    axes[2].set_xticks(x)
    axes[2].set_xticklabels([ALGO_LABELS[a] for a in ALGO_ORDER], rotation=15, ha="right")
    axes[2].set_ylabel("Avg Query Matching Time (ms / query)")
    axes[2].set_title("Mean CPU Query Runtime (295,704 DB profiles)")
    axes[2].set_ylim(0, max(rt.values) * 1.18)
    axes[2].grid(axis="y", alpha=0.3)

    plt.suptitle("Conventional Baselines under Clean Conditions (Candidate D, N=3,000 queries)", fontsize=12, fontweight="bold")
    plt.tight_layout()
    plt.savefig(out_path, dpi=150)
    plt.close(fig)


def plot_robustness_sweeps(df_test: pd.DataFrame, out_path: Path) -> None:
    sweeps = [
        ("Gaussian Noise", [("clean", 0), ("sigma1", 1), ("sigma2", 2), ("sigma5", 5), ("sigma10", 10), ("sigma20", 20)], "Gaussian Noise σ (m)"),
        ("Sparsification", [("clean", 100), ("keep75", 75), ("keep50", 50), ("keep25", 25)], "Kept Samples (%)"),
        ("Constant Bias (σ=2 m)", [("bias0", 0), ("bias5", 5), ("bias20", 20)], "Bias Std (m)"),
        ("Linear Drift (σ=2 m)", [("drift0", 0), ("drift5", 5), ("drift20", 20)], "Drift Std (m)"),
    ]
    fig, axes = plt.subplots(2, 2, figsize=(12.5, 8.5), sharey=True)
    for ax, (title, cond_pairs, xlabel) in zip(axes.ravel(), sweeps):
        cond_names = [c for c, _ in cond_pairs]
        xs = [v for _, v in cond_pairs]
        for algo in ALGO_ORDER:
            sub = df_test[(df_test["algorithm"] == algo) & (df_test["condition"].isin(cond_names))].set_index("condition").reindex(cond_names)
            ax.plot(xs, sub["top1_accuracy"].values * 100, marker=ALGO_MARKERS[algo], color=ALGO_COLORS[algo], lw=2, markersize=6, label=ALGO_LABELS[algo])
        if title == "Sparsification":
            ax.invert_xaxis()
        ax.set_title(title, fontweight="bold")
        ax.set_xlabel(xlabel)
        ax.set_ylabel("Top-1 Accuracy (%)")
        ax.set_ylim(15, 103)
        ax.grid(True, alpha=0.3)
        ax.legend(fontsize=8.5)
    plt.suptitle("Robustness Comparison Across Degradation Sweeps (Candidate D Test Set, N=3,000)", fontsize=12.5, fontweight="bold")
    plt.tight_layout()
    plt.savefig(out_path, dpi=150)
    plt.close(fig)


def main() -> None:
    cfg = load_project_config()
    results_dir = PROJECT_ROOT / cfg["paths"]["results_dir"]
    fig_dir = results_dir / "figures"
    fig_dir.mkdir(parents=True, exist_ok=True)

    df_val = pd.read_csv(results_dir / "baseline_val.csv")
    df_test = pd.read_csv(results_dir / "baseline_test.csv")

    _bar_across_conditions(
        df_test,
        metric="top1_accuracy",
        ylabel="Top-1 Accuracy (tol = 150 m)",
        title="Candidate D Test Top-1 Accuracy Across All Noise Conditions (N = 3,000 queries)",
        out_path=fig_dir / "01_top1_accuracy_conditions.png",
        ylim=(0, 1.05),
    )
    _bar_across_conditions(
        df_test,
        metric="top5_accuracy",
        ylabel="Top-5 Accuracy (tol = 150 m)",
        title="Candidate D Test Top-5 Accuracy Across All Noise Conditions (N = 3,000 queries)",
        out_path=fig_dir / "02_top5_accuracy_conditions.png",
        ylim=(0, 1.05),
    )
    _bar_across_conditions(
        df_test,
        metric="median_localization_error_m",
        ylabel="Median Localization Error (m, log scale)",
        title="Candidate D Test Median Localization Error Across Conditions (N = 3,000 queries)",
        out_path=fig_dir / "03_localization_error_conditions.png",
        log_y=True,
    )
    plot_clean_comparison(df_val, df_test, fig_dir / "04_clean_algorithm_comparison.png")
    plot_robustness_sweeps(df_test, fig_dir / "05_robustness_curves.png")
    print(f"Saved 5 plots to {fig_dir}")


if __name__ == "__main__":
    main()

