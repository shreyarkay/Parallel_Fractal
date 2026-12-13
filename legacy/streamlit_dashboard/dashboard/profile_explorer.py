"""Page 3 — Elevation Profile Explorer."""

import numpy as np
import streamlit as st

from dashboard.utils.data_loader import get_blocks_metadata, get_dataset_npz, get_dem_overview_and_downsampled, get_project_config, raster_xy_to_utm
from dashboard.utils.formatters import render_kpi_card, render_page_header
from dashboard.utils.metrics import compute_profile_stats
from dashboard.utils.visualizations import plot_heading_compass, plot_profile_comparison, plot_single_profile


def render() -> None:
    render_page_header(
        "Elevation Profile Explorer",
        "Inspect 1D terrain elevation trajectories extracted from the 2D DEM along 8 discrete headings.",
    )

    cfg = get_project_config()
    spacing_m = float(cfg["profile"]["sample_spacing_m"])
    d = get_dataset_npz()
    blocks = get_blocks_metadata()
    dem_info = get_dem_overview_and_downsampled("masked", stride=8)

    split_map = {
        "Training (100,000)": "train",
        "Validation Queries (3,000)": "val_q",
        "Test Queries (3,000)": "test_q",
    }
    c1, c2, c3, c4 = st.columns([1.4, 1.1, 1.1, 1.0])
    with c1:
        split_label = st.selectbox("Dataset Split", list(split_map.keys()))
        prefix = split_map[split_label]
    split_name = "train" if prefix == "train" else ("val" if prefix == "val_q" else "test")
    split_blocks = [b for b in blocks if b["split"] == split_name]

    X = d[f"{prefix}_X"]
    XY = d[f"{prefix}_xy"]
    HEAD = d[f"{prefix}_head"]
    BLK = d[f"{prefix}_block"]

    with c2:
        heading_filter = st.selectbox("Filter by Heading", ["All Headings"] + [f"{i * 45}°" for i in range(8)])
    if heading_filter == "All Headings":
        valid_indices = np.arange(len(X))
    else:
        target_h = int(heading_filter.replace("°", "")) // 45
        valid_indices = np.where(HEAD == target_h)[0]

    with c3:
        pos_idx = st.number_input(
            f"Profile Selection (0–{len(valid_indices) - 1})",
            min_value=0,
            max_value=len(valid_indices) - 1,
            value=0,
            step=1,
        )
        prof_idx = int(valid_indices[int(pos_idx)])
    with c4:
        n_samples = st.slider("Displayed Samples", min_value=8, max_value=int(X.shape[1]), value=int(X.shape[1]), step=4)

    profile = np.array(X[prof_idx][:n_samples], dtype=np.float32)
    stats = compute_profile_stats(profile, spacing_m=spacing_m)
    heading_deg = int(HEAD[prof_idx]) * 45
    blk_meta = split_blocks[int(BLK[prof_idx])]
    easting, northing = raster_xy_to_utm(XY[prof_idx], dem_info["transform_tuple"])

    k1, k2, k3, k4, k5 = st.columns(5)
    with k1:
        render_kpi_card("Min / Max Elev", f"{stats['min_m']:.1f} / {stats['max_m']:.1f} m", f"Block {blk_meta['id']}")
    with k2:
        render_kpi_card("Mean / Std", f"{stats['mean_m']:.1f} / {stats['std_m']:.1f} m", f"Heading {heading_deg}°")
    with k3:
        render_kpi_card("Profile Length", f"{stats['length_m']:,.0f} m", f"{n_samples} samples @ {int(spacing_m)} m")
    with k4:
        render_kpi_card("Start Easting", f"{easting[0]:,.1f} m", "EPSG:32643")
    with k5:
        render_kpi_card("Start Northing", f"{northing[0]:,.1f} m", f"Index #{prof_idx}")

    col_main, col_comp = st.columns([2.2, 1.0])
    with col_main:
        st.plotly_chart(
            plot_single_profile(profile, spacing_m=spacing_m, title=f"{split_label} — Profile #{prof_idx} ({blk_meta['id']}, {heading_deg}°)"),
            width="stretch",
        )
    with col_comp:
        st.plotly_chart(plot_heading_compass(heading_deg), width="stretch")

    st.subheader("Compare Two Profiles Within Split")
    pcol1, pcol2, pcol3 = st.columns([1.2, 1.2, 1.2])
    with pcol1:
        idx_b = st.number_input("Comparison Profile B Index", min_value=0, max_value=len(X) - 1, value=min(10, len(X) - 1), step=1)
    with pcol2:
        comp_mode = st.selectbox("Comparison View", ["Raw Elevation", "Demeaned", "Difference (Profile A − Profile B)"])
    with pcol3:
        b_head = int(HEAD[int(idx_b)]) * 45
        b_blk = split_blocks[int(BLK[int(idx_b)])]["id"]
        st.markdown(f"<div class='tm-note'><strong>Profile B:</strong> #{int(idx_b)} | {b_blk} | {b_head}°</div>", unsafe_allow_html=True)

    prof_b = np.array(X[int(idx_b)][:n_samples], dtype=np.float32)
    st.plotly_chart(
        plot_profile_comparison(profile, prof_b, f"Profile A (#{prof_idx})", f"Profile B (#{int(idx_b)})", spacing_m=spacing_m, mode=comp_mode),
        width="stretch",
    )
