"""Page 2 — Terrain Dataset Explorer."""

import streamlit as st

from dashboard.utils.data_loader import get_block_elevation_summary, get_dem_overview_and_downsampled
from dashboard.utils.formatters import render_kpi_card, render_page_header
from dashboard.utils.visualizations import plot_dem_and_blocks, plot_split_terrain_comparison


def render() -> None:
    render_page_header(
        "Terrain Dataset Explorer",
        "Interactive inspection of the Copernicus GLO-30 Western Ghats DEM and Candidate D geographic block splits.",
    )

    c_ctrl1, c_ctrl2 = st.columns([2, 1])
    with c_ctrl1:
        dem_choice = st.radio(
            "DEM Layer",
            options=["Sea-Masked DEM (region2_masked.tif)", "Projected UTM DEM (region2_utm.tif)"],
            horizontal=True,
        )
    with c_ctrl2:
        show_blocks = st.checkbox("Overlay 12 Candidate D Blocks", value=True)

    dem_kind = "masked" if "Masked" in dem_choice else "utm"
    dem_info = get_dem_overview_and_downsampled(dem_kind=dem_kind, stride=8)
    blocks_df = get_block_elevation_summary()

    k1, k2, k3, k4 = st.columns(4)
    with k1:
        render_kpi_card("Dimensions", f"{dem_info['width']:,} × {dem_info['height']:,}", f"30 m resolution ({dem_info['crs']})")
    with k2:
        render_kpi_card("Min / Max Elevation", f"{dem_info['elev_min_m']:.1f} / {dem_info['elev_max_m']:.1f} m", "Valid pixels only")
    with k3:
        render_kpi_card("Mean Elevation", f"{dem_info['elev_mean_m']:.2f} m", f"{dem_info['valid_pixels']:,} valid pixels")
    with k4:
        render_kpi_card("Masked / NoData", f"{dem_info['invalid_pct']:.2f}%", f"{dem_info['invalid_pixels']:,} pixels")

    st.plotly_chart(plot_dem_and_blocks(dem_info, blocks_df, show_blocks=show_blocks), width="stretch")

    st.markdown(
        """
        <div class="tm-note">
            <strong>Candidate D Geographic Split Design:</strong> The 12 valid 700 × 700 pixel blocks (21 km × 21 km each)
            are separated by 128-pixel (3,840 m) orthogonal gaps—strictly exceeding the 3,780 m profile length to prevent
            spatial data leakage. Candidate D was selected over all 18,480 valid (6/3/3) partitions by jointly balancing
            elevation and roughness distributions while ensuring coastal, escarpment, and plateau coverage across Train, Val, and Test.
        </div>
        """,
        unsafe_allow_html=True,
    )

    st.subheader("Split-Level Terrain Comparison & Per-Block Statistics")
    st.plotly_chart(plot_split_terrain_comparison(blocks_df), width="stretch")

    split_summary = (
        blocks_df.groupby("split")
        .agg(
            blocks=("id", "count"),
            elev_mean_m=("elev_mean_m", "mean"),
            elev_min_m=("elev_min_m", "min"),
            elev_max_m=("elev_max_m", "max"),
            rough_mean_m_px=("roughness_m_px", "mean"),
            rough_min_m_px=("roughness_m_px", "min"),
            rough_max_m_px=("roughness_m_px", "max"),
        )
        .reindex(["train", "val", "test"])
        .reset_index()
    )
    st.dataframe(split_summary.round(2), width="stretch", hide_index=True)

    with st.expander("View All 12 Candidate D Block Statistics"):
        st.dataframe(blocks_df.round(3), width="stretch", hide_index=True)
