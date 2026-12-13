"""Page 1 — Overview of TerrainMatch research implementation."""

import streamlit as st

from dashboard.utils.data_loader import (
    get_baseline_results,
    get_blocks_metadata,
    get_dataset_summary,
    get_dem_overview_and_downsampled,
    get_project_config,
)
from dashboard.utils.formatters import render_kpi_card, render_page_header


def render() -> None:
    render_page_header(
        "Research Overview — TerrainMatch",
        "Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation (Phases 1–4 Active Demonstration)",
    )

    cfg = get_project_config()
    blocks = get_blocks_metadata()
    ds_info = get_dataset_summary()
    dem_info = get_dem_overview_and_downsampled("masked", stride=8)
    shapes = ds_info["shapes"]

    try:
        df_test = get_baseline_results("test")
        n_algos = int(df_test["algorithm"].nunique())
    except Exception:
        n_algos = 4

    st.subheader("Verified Dataset & Experiment Scope")
    r1 = st.columns(5)
    with r1[0]:
        render_kpi_card("DEM Resolution", f"{cfg['dem']['resolution_m']} m", cfg["dem"]["processed_crs"])
    with r1[1]:
        render_kpi_card("Terrain Blocks", f"{len(blocks)}", "6 Train / 3 Val / 3 Test (Cand D)")
    with r1[2]:
        render_kpi_card("Training Profiles", f"{shapes['train_X'][0]:,}", f"{shapes['train_X'][1]} samples / profile")
    with r1[3]:
        render_kpi_card("Val / Test Queries", f"{shapes['val_q_X'][0]:,} / {shapes['test_q_X'][0]:,}", "Off-grid continuous starts")
    with r1[4]:
        render_kpi_card("Val / Test DB", f"{shapes['val_db_X'][0]:,}", "Per split (120 m stride, 8 headings)")

    r2 = st.columns(4)
    with r2[0]:
        render_kpi_card("Noise Conditions", f"{len(ds_info['test_conditions'])}", "Per split (clean + 17 degraded)")
    with r2[1]:
        render_kpi_card("Conventional Baselines", f"{n_algos}", "Raw MSE, Demean MSE, NCC, MAD")
    with r2[2]:
        prof_len_m = int((cfg["profile"]["length_samples"] - 1) * cfg["profile"]["sample_spacing_m"])
        render_kpi_card("Profile Span", f"{prof_len_m:,} m", f"{cfg['profile']['length_samples']} pts @ {int(cfg['profile']['sample_spacing_m'])} m")
    with r2[3]:
        render_kpi_card("Localization Tolerance", f"{int(cfg['evaluation']['localization_tolerance_m'])} m", "Euclidean proximity threshold")

    st.subheader("Research Pipeline Status")
    steps = [
        ("1. Copernicus GLO-30 DEM", "COMPLETED", "Raw 1-arc-second geographic GeoTIFFs verified (region1 & region2)."),
        ("2. DEM Preprocessing & Sea Masking", "COMPLETED", "Auto-UTM EPSG:32643 reprojection (30 m, bilinear) & connected-component sea masking."),
        ("3. Candidate D Geographic Splitting", "COMPLETED", "12 non-overlapping 700×700 px blocks with 128 px (3,840 m) gaps; joint terrain balance."),
        ("4. Terrain-Profile Generation", "COMPLETED", "Opt1 symmetric [128, 572) sampling; unbiased 12.50% across 8 headings."),
        ("5. Noise & Degradation Simulation", "COMPLETED", "18 conditions per split with independent validation/test RNG seeds."),
        ("6. Conventional DEM Matching", "COMPLETED", "Full 3,000-query benchmarks for Raw MSE, Demeaned MSE, NCC, and Demeaned MAD."),
        ("7. Deep-Learning Matching (CNNs)", "PENDING", "Standalone 1D CNN (500 m cells) and Contrastive 1D CNN (InfoNCE) not yet implemented."),
    ]
    for title, status, desc in steps:
        pill = '<span class="tm-pill-done">Completed</span>' if status == "COMPLETED" else '<span class="tm-pill-pending">Pending (Phase 5+)</span>'
        st.markdown(
            f'<div class="tm-card"><strong>{title}</strong> &nbsp; {pill}<br>'
            f'<span style="color:#4A6485;font-size:0.87rem;">{desc}</span></div>',
            unsafe_allow_html=True,
        )

    st.subheader("Study Dataset Information")
    c1, c2 = st.columns(2)
    left, bottom, right, top = dem_info["bounds"]
    with c1:
        st.markdown(
            f"""
            <div class="tm-card">
                <div class="tm-kpi-label">Primary Research Region (region2)</div>
                <ul style="margin:0.4rem 0 0 1.1rem;color:#243B5A;font-size:0.9rem;">
                    <li><strong>Study Area:</strong> Western Ghats & Coastal Karnataka, India (~97.6 km × 99.6 km)</li>
                    <li><strong>Processed CRS:</strong> {dem_info['crs']}</li>
                    <li><strong>Raster Dimensions:</strong> {dem_info['width']:,} × {dem_info['height']:,} pixels ({dem_info['res'][0]:.0f} m × {dem_info['res'][1]:.0f} m)</li>
                    <li><strong>UTM Extent:</strong> E [{left:,.1f}, {right:,.1f}] m, N [{bottom:,.1f}, {top:,.1f}] m</li>
                    <li><strong>Masked Land Elevation:</strong> {dem_info['elev_min_m']:.2f} m to {dem_info['elev_max_m']:.2f} m (mean {dem_info['elev_mean_m']:.2f} m)</li>
                </ul>
            </div>
            """,
            unsafe_allow_html=True,
        )
    with c2:
        st.markdown(
            """
            <div class="tm-card">
                <div class="tm-kpi-label">Scientific Notes & Known Limitations</div>
                <ul style="margin:0.4rem 0 0 1.1rem;color:#243B5A;font-size:0.9rem;">
                    <li><strong>Surface Model (DSM) Limitation:</strong> Copernicus DEM GLO-30 is a Digital Surface Model capturing canopy and man-made structures, not a bare-earth Digital Terrain Model (DTM).</li>
                    <li><strong>Single-Region Scope:</strong> Primary evaluation covers one ~100 × 100 km region (<code>region1</code> is retained solely for pipeline debugging).</li>
                    <li><strong>Position-Only Tolerance:</strong> The 150 m localization check evaluates spatial proximity and does not penalize heading mismatch.</li>
                    <li><strong>Attribution:</strong> Copernicus DEM GLO-30 (c) DLR e.V.</li>
                </ul>
            </div>
            """,
            unsafe_allow_html=True,
        )

