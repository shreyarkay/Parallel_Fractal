"""TerrainMatch — Interactive Research Dashboard for GPS-Denied Terrain Localization."""

import sys
from pathlib import Path

import streamlit as st

# Ensure project root is on sys.path regardless of launch directory
ROOT_DIR = Path(__file__).resolve().parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dashboard import (
    baseline_performance,
    dataset_explorer,
    matching_demo,
    noise_analysis,
    overview,
    profile_explorer,
)
from dashboard.utils.formatters import inject_custom_css

st.set_page_config(
    page_title="TerrainMatch | GPS-Denied Terrain Localization",
    page_icon="🗺️",
    layout="wide",
    initial_sidebar_state="expanded",
)

inject_custom_css()

PAGES = {
    "1. Overview": overview.render,
    "2. Terrain Dataset Explorer": dataset_explorer.render,
    "3. Elevation Profile Explorer": profile_explorer.render,
    "4. Noise Analysis": noise_analysis.render,
    "5. Baseline Performance": baseline_performance.render,
    "6. Interactive Matching Demo": matching_demo.render,
}

with st.sidebar:
    st.markdown("## TerrainMatch")
    st.caption("Terrain Intelligence & GPS-Denied Localization Research Platform")
    st.divider()
    selection = st.radio("Navigation", list(PAGES.keys()), label_visibility="collapsed")
    st.divider()
    st.markdown(
        """
        **Project Title**  
        Deep-Learning Based Terrain Profile Matching for Robust GPS-Denied Navigation

        **Current Scope**  
        Phases 1–4 Complete (Candidate D Split, Opt1 Trajectories, Independent Noise, Conventional Baselines).  
        *Phase 5 CNN models pending.*
        """
    )

try:
    PAGES[selection]()
except FileNotFoundError as exc:
    st.error(f"Required project artifact missing: {exc}")
except Exception as exc:
    st.error(f"Unexpected error rendering page '{selection}': {exc}")

