"""Page 6 — Interactive Terrain Matching Demonstration."""

import pandas as pd
import streamlit as st

from dashboard.utils.data_loader import (
    get_block_elevation_summary,
    get_dataset_summary,
    get_dem_overview_and_downsampled,
    get_project_config,
    raster_xy_to_utm,
)
from dashboard.utils.formatters import ALGO_LABELS, format_condition_label, render_kpi_card, render_page_header
from dashboard.utils.metrics import run_single_query_match
from dashboard.utils.visualizations import plot_matching_map, plot_matching_profiles


def render() -> None:
    render_page_header(
        "Interactive Terrain Matching Demo",
        "Run live Top-5 retrieval against the 295,704-profile reference database using src/baselines.py.",
    )

    cfg = get_project_config()
    spacing_m = float(cfg["profile"]["sample_spacing_m"])
    ds_info = get_dataset_summary()
    blocks_df = get_block_elevation_summary()
    dem_info = get_dem_overview_and_downsampled("masked", stride=8)

    c1, c2, c3, c4 = st.columns([1.0, 1.4, 1.0, 1.2])
    with c1:
        split_label = st.selectbox("Split", ["Test", "Validation"])
        split = "test" if split_label == "Test" else "val"
    with c2:
        cond = st.selectbox("Noise Condition", ds_info[f"{split}_conditions"], format_func=format_condition_label)
    with c3:
        n_q = ds_info["shapes"][f"{split}_q_X"][0]
        q_idx = st.number_input(f"Query Index (0–{n_q - 1})", min_value=0, max_value=n_q - 1, value=0, step=1)
    with c4:
        algo = st.selectbox("Matching Algorithm", ["mse_raw", "mse_demean", "ncc", "mad_demean"], format_func=lambda a: ALGO_LABELS[a])

    run_btn = st.button("Run Live Matching", type="primary")
    state_key = "tm_last_match"
    params = (split, cond, int(q_idx), algo)

    if run_btn or state_key not in st.session_state or st.session_state[state_key]["params"] != params:
        with st.spinner(f"Matching query #{int(q_idx)} against 295,704 {split} database profiles..."):
            res = run_single_query_match(split=split, condition=cond, query_idx=int(q_idx), algorithm=algo, k=5)
        st.session_state[state_key] = {"params": params, "res": res}

    res = st.session_state[state_key]["res"]
    top1 = res["candidates"][0]
    split_blocks = blocks_df[blocks_df["split"] == split].reset_index(drop=True)
    tf = dem_info["transform_tuple"]
    qe, qn = raster_xy_to_utm(res["query_xy"], tf)
    pe, pn = raster_xy_to_utm(top1["xy"], tf)

    score_name = "NCC Score (max=1)" if algo == "ncc" else f"{ALGO_LABELS[algo]} Distance (min=0)"
    k1, k2, k3, k4 = st.columns(4)
    with k1:
        render_kpi_card("Top-1 Localization Error", f"{res['top1_error_m']:.1f} m", "HIT (<= 150 m)" if res["top1_hit"] else "MISS (> 150 m)")
    with k2:
        render_kpi_card("Best Top-5 Error", f"{res['top5_min_error_m']:.1f} m", "HIT (<= 150 m)" if res["top5_hit"] else "MISS (> 150 m)")
    with k3:
        render_kpi_card("Top-1 Score", f"{top1['score']:.4f}", score_name)
    with k4:
        render_kpi_card("Predicted vs Actual Heading", f"{top1['heading_deg']}° vs {res['query_heading_deg']}°", f"Block {split_blocks.loc[top1['block_pos'], 'id']}")

    st.markdown(
        f"""
        <div class="tm-note">
            <strong>Scientific Localization Distinction:</strong> Continuous off-grid query #{int(q_idx)}
            (actual UTM: E {qe[0]:,.1f} m, N {qn[0]:,.1f} m in <code>{split_blocks.loc[res['query_block_pos'], 'id']}</code>)
            is matched against the discrete 120 m-stride reference database. Top-1 retrieves reference profile
            <code>#{top1['db_index']}</code> (predicted UTM: E {pe[0]:,.1f} m, N {pn[0]:,.1f} m), yielding a geographic
            localization error of <strong>{res['top1_error_m']:.1f} m</strong> (threshold: {res['tol_m']:.0f} m).
            This is continuous 150 m proximity localization rather than exact vector retrieval or 500 m cell classification.
        </div>
        """,
        unsafe_allow_html=True,
    )

    st.plotly_chart(plot_matching_profiles(res, spacing_m=spacing_m), width="stretch")

    col_tbl, col_map = st.columns([1.05, 1.35])
    with col_tbl:
        st.subheader("Top-5 Retrieved Reference Profiles")
        rows = []
        for cand in res["candidates"]:
            ce, cn = raster_xy_to_utm(cand["xy"], tf)
            rows.append(
                {
                    "Rank": cand["rank"],
                    "DB Index": cand["db_index"],
                    "Block": split_blocks.loc[cand["block_pos"], "id"],
                    "Heading": f"{cand['heading_deg']}°",
                    "Score": round(cand["score"], 4),
                    "Easting (m)": round(float(ce[0]), 1),
                    "Northing (m)": round(float(cn[0]), 1),
                    "Error (m)": round(cand["error_m"], 1),
                    "<= 150 m": "Yes" if cand["within_tol"] else "No",
                }
            )
        st.dataframe(pd.DataFrame(rows), width="stretch", hide_index=True)

    with col_map:
        st.plotly_chart(plot_matching_map(res, dem_info, blocks_df), width="stretch")
