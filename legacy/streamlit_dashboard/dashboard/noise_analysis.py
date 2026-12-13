"""Page 4 — Noise & Degradation Analysis."""

import numpy as np
import streamlit as st

from dashboard.utils.data_loader import get_conditions_npz, get_dataset_summary, get_project_config
from dashboard.utils.formatters import CONDITION_DESCRIPTIONS, NOISE_CATEGORIES, format_condition_label, render_kpi_card, render_page_header
from dashboard.utils.metrics import compute_degradation_metrics
from dashboard.utils.visualizations import plot_noise_overlay_and_diff


def render() -> None:
    render_page_header(
        "Noise & Measurement Degradation Analysis",
        "Inspect pre-generated sensor error models from region2_conditions.npz across validation and test queries.",
    )

    cfg = get_project_config()
    spacing_m = float(cfg["profile"]["sample_spacing_m"])
    ds_info = get_dataset_summary()
    c_npz = get_conditions_npz()

    c1, c2, c3, c4 = st.columns([1.0, 1.3, 1.4, 1.0])
    with c1:
        split_label = st.selectbox("Split", ["Validation", "Test"])
        split = "val" if split_label == "Validation" else "test"
    avail_conds = set(ds_info[f"{split}_conditions"])

    with c2:
        cat = st.selectbox("Noise Category", list(NOISE_CATEGORIES.keys()))
        cat_conds = [cond for cond in NOISE_CATEGORIES[cat] if cond in avail_conds]
    with c3:
        cond = st.selectbox("Severity / Condition", cat_conds, format_func=format_condition_label)

    clean_arr = c_npz[f"{split}_clean"]
    deg_arr = c_npz[f"{split}_{cond}"]
    with c4:
        q_idx = st.number_input(f"Query Index (0–{len(clean_arr) - 1})", min_value=0, max_value=len(clean_arr) - 1, value=0, step=1)

    clean_p = np.array(clean_arr[int(q_idx)], dtype=np.float32)
    deg_p = np.array(deg_arr[int(q_idx)], dtype=np.float32)
    m = compute_degradation_metrics(clean_p, deg_p, cond)

    k1, k2, k3, k4 = st.columns(4)
    with k1:
        render_kpi_card("Profile RMSE", f"{m['rmse_m']:.3f} m", "Degraded vs Clean")
    with k2:
        render_kpi_card("Profile MAE", f"{m['mae_m']:.3f} m", "Mean absolute error")
    with k3:
        render_kpi_card("Max Abs Deviation", f"{m['max_abs_m']:.3f} m", "Peak sample error")
    with k4:
        render_kpi_card("Retained Samples", f"{m['retained_pct']:.1f}%", f"{m['retained_count']} / {len(clean_p)} samples")

    st.markdown(
        f"<div class='tm-note'><strong>Condition Details ({split}_{cond}):</strong> "
        f"{CONDITION_DESCRIPTIONS.get(cond, 'Precomputed dataset degradation condition.')}</div>",
        unsafe_allow_html=True,
    )

    st.plotly_chart(plot_noise_overlay_and_diff(clean_p, deg_p, cond, spacing_m=spacing_m), width="stretch")
