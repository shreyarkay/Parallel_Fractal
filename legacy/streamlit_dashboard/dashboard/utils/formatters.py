"""Shared styling, CSS cards, and display formatters for TerrainMatch."""

import html
import streamlit as st

ALGO_LABELS = {
    "mse_raw": "Raw MSE",
    "mse_demean": "Demeaned MSE",
    "ncc": "NCC",
    "mad_demean": "Demeaned MAD",
}

ALGO_COLORS = {
    "mse_raw": "#1D4ED8",
    "mse_demean": "#059669",
    "ncc": "#D97706",
    "mad_demean": "#DC2626",
}

SPLIT_COLORS = {
    "train": "#1D4ED8",
    "val": "#D97706",
    "test": "#DC2626",
}

NOISE_CATEGORIES = {
    "Clean": ["clean"],
    "Gaussian Noise": ["sigma0", "sigma1", "sigma2", "sigma5", "sigma10", "sigma20"],
    "Sparsification": ["keep100", "keep75", "keep50", "keep25"],
    "Elevation Bias": ["bias0", "bias5", "bias20"],
    "Elevation Drift": ["drift0", "drift5", "drift20"],
    "Combined Degradation": ["combined"],
}

CONDITION_DESCRIPTIONS = {
    "clean": "Unperturbed terrain profile sampled cleanly from the 30 m DEM.",
    "sigma0": "Gaussian noise with σ = 0 m (identical to clean).",
    "sigma1": "Additive zero-mean Gaussian sensor noise (σ = 1 m per sample).",
    "sigma2": "Additive zero-mean Gaussian sensor noise (σ = 2 m per sample).",
    "sigma5": "Additive zero-mean Gaussian sensor noise (σ = 5 m per sample).",
    "sigma10": "Additive zero-mean Gaussian sensor noise (σ = 10 m per sample).",
    "sigma20": "Additive zero-mean Gaussian sensor noise (σ = 20 m per sample).",
    "keep100": "100% of profile samples retained (identical to clean).",
    "keep75": "75% of samples retained (48/64); missing samples linearly interpolated.",
    "keep50": "50% of samples retained (32/64); missing samples linearly interpolated.",
    "keep25": "25% of samples retained (16/64); missing samples linearly interpolated.",
    "bias0": "Constant elevation bias ~ N(0, 0 m) + σ = 2 m Gaussian sensor noise.",
    "bias5": "Constant elevation bias ~ N(0, 5 m) + σ = 2 m Gaussian sensor noise (barometric offset).",
    "bias20": "Constant elevation bias ~ N(0, 20 m) + σ = 2 m Gaussian sensor noise (barometric offset).",
    "drift0": "Linear ramp drift ~ N(0, 0 m) + σ = 2 m Gaussian sensor noise.",
    "drift5": "Linear ramp drift ~ N(0, 5 m) end-to-end + σ = 2 m Gaussian sensor noise.",
    "drift20": "Linear ramp drift ~ N(0, 20 m) end-to-end + σ = 2 m Gaussian sensor noise.",
    "combined": "Simultaneous σ = 5 m Gaussian noise, bias ~ N(0, 5 m), drift ~ N(0, 5 m), and 50% sparsification.",
}


def inject_custom_css() -> None:
    st.markdown(
        """
        <style>
        .block-container {
            padding-top: 1.5rem;
            padding-bottom: 2rem;
            max-width: 1320px;
        }
        h1, h2, h3, h4 {
            color: #0F294A;
            font-weight: 700;
            letter-spacing: -0.01em;
        }
        .tm-banner {
            background: #F3F7FC;
            border: 1px solid #D7E3F4;
            border-left: 5px solid #1D4ED8;
            border-radius: 10px;
            padding: 1rem 1.25rem;
            margin-bottom: 1.15rem;
        }
        .tm-banner-title {
            color: #0F294A;
            font-size: 1.35rem;
            font-weight: 700;
            margin: 0;
        }
        .tm-banner-sub {
            color: #3B5578;
            font-size: 0.92rem;
            margin: 0.25rem 0 0 0;
        }
        .tm-card {
            background: #FFFFFF;
            border: 1px solid #DCE6F5;
            border-radius: 10px;
            padding: 0.9rem 1.05rem;
            box-shadow: 0 1px 3px rgba(15, 41, 74, 0.05);
            margin-bottom: 0.65rem;
        }
        .tm-kpi-label {
            color: #4A6485;
            font-size: 0.78rem;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.03em;
            margin-bottom: 0.2rem;
        }
        .tm-kpi-val {
            color: #0F294A;
            font-size: 1.45rem;
            font-weight: 700;
            line-height: 1.2;
        }
        .tm-kpi-sub {
            color: #5A7394;
            font-size: 0.78rem;
            margin-top: 0.2rem;
        }
        .tm-pill-done {
            display: inline-block;
            background: #DCFCE7;
            color: #166534;
            border: 1px solid #BBF7D0;
            border-radius: 999px;
            padding: 0.15rem 0.6rem;
            font-size: 0.76rem;
            font-weight: 600;
        }
        .tm-pill-pending {
            display: inline-block;
            background: #FEF3C7;
            color: #92400E;
            border: 1px solid #FDE68A;
            border-radius: 999px;
            padding: 0.15rem 0.6rem;
            font-size: 0.76rem;
            font-weight: 600;
        }
        .tm-note {
            background: #F8FAFD;
            border: 1px solid #DCE6F5;
            border-radius: 8px;
            padding: 0.75rem 1rem;
            color: #243B5A;
            font-size: 0.88rem;
        }
        </style>
        """,
        unsafe_allow_html=True,
    )


def render_page_header(title: str, subtitle: str) -> None:
    st.markdown(
        f"""
        <div class="tm-banner">
            <div class="tm-banner-title">{html.escape(title)}</div>
            <div class="tm-banner-sub">{html.escape(subtitle)}</div>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_kpi_card(label: str, value: str, subtext: str = "") -> None:
    sub_html = f'<div class="tm-kpi-sub">{html.escape(subtext)}</div>' if subtext else ""
    st.markdown(
        f"""
        <div class="tm-card">
            <div class="tm-kpi-label">{html.escape(label)}</div>
            <div class="tm-kpi-val">{html.escape(value)}</div>
            {sub_html}
        </div>
        """,
        unsafe_allow_html=True,
    )


def format_condition_label(cond: str) -> str:
    mapping = {
        "clean": "Clean (No Noise)",
        "sigma0": "Gaussian σ = 0 m",
        "sigma1": "Gaussian σ = 1 m",
        "sigma2": "Gaussian σ = 2 m",
        "sigma5": "Gaussian σ = 5 m",
        "sigma10": "Gaussian σ = 10 m",
        "sigma20": "Gaussian σ = 20 m",
        "keep100": "Sparsity 100% Kept",
        "keep75": "Sparsity 75% Kept",
        "keep50": "Sparsity 50% Kept",
        "keep25": "Sparsity 25% Kept",
        "bias0": "Bias 0 m (σ = 2 m)",
        "bias5": "Bias 5 m (σ = 2 m)",
        "bias20": "Bias 20 m (σ = 2 m)",
        "drift0": "Drift 0 m (σ = 2 m)",
        "drift5": "Drift 5 m (σ = 2 m)",
        "drift20": "Drift 20 m (σ = 2 m)",
        "combined": "Combined Degradation",
    }
    return mapping.get(cond, cond)

