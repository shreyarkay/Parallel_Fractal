"""Interactive Plotly visualizations for TerrainMatch."""

import numpy as np
import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots

from dashboard.utils.data_loader import raster_xy_to_utm
from dashboard.utils.formatters import ALGO_COLORS, ALGO_LABELS, SPLIT_COLORS, format_condition_label

ALGO_ORDER = ["mse_raw", "mse_demean", "ncc", "mad_demean"]
COND_ORDER = [
    "clean", "sigma1", "sigma2", "sigma5", "sigma10", "sigma20",
    "keep75", "keep50", "keep25", "bias0", "bias5", "bias20",
    "drift0", "drift5", "drift20", "combined",
]
TERRAIN_COLORSCALE = [
    [0.0, "#1D4E89"],
    [0.15, "#2B8CBE"],
    [0.35, "#41AB5D"],
    [0.60, "#E6E19E"],
    [0.82, "#A67C52"],
    [1.0, "#F8FAFC"],
]


def _apply_base_layout(fig: go.Figure, height: int = 440) -> go.Figure:
    fig.update_layout(
        template="plotly_white",
        height=height,
        margin=dict(l=55, r=25, t=48, b=48),
        font=dict(color="#0F294A", size=12),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0),
    )
    return fig


def plot_dem_and_blocks(dem_info: dict, blocks_df: pd.DataFrame | None = None, show_blocks: bool = True) -> go.Figure:
    small = dem_info["small"]
    left, bottom, right, top = dem_info["bounds"]
    xs = np.linspace(left / 1000.0, right / 1000.0, small.shape[1])
    ys = np.linspace(top / 1000.0, bottom / 1000.0, small.shape[0])

    fig = go.Figure(
        data=go.Heatmap(
            z=small,
            x=xs,
            y=ys,
            colorscale=TERRAIN_COLORSCALE,
            colorbar=dict(title="Elev (m)"),
            hovertemplate="Easting: %{x:.2f} km<br>Northing: %{y:.2f} km<br>Elevation: %{z:.1f} m<extra></extra>",
        )
    )

    if show_blocks and blocks_df is not None:
        a, _, c, _, e, f = dem_info["transform_tuple"]
        px_m = 30.0
        for _, row in blocks_df.iterrows():
            r0, c0 = row["row"], row["col"]
            x0 = (c + c0 * px_m) / 1000.0
            x1 = (c + (c0 + 700) * px_m) / 1000.0
            y0 = (f - r0 * px_m) / 1000.0
            y1 = (f - (r0 + 700) * px_m) / 1000.0
            clr = SPLIT_COLORS[row["split"]]
            fig.add_shape(
                type="rect",
                x0=x0, x1=x1, y0=y1, y1=y0,
                line=dict(color=clr, width=2.5),
            )
            fig.add_annotation(
                x=(x0 + x1) / 2.0,
                y=(y0 + y1) / 2.0,
                text=f"<b>{row['id'][-3:]}</b><br>{row['split']}",
                showarrow=False,
                font=dict(color=clr, size=10),
                bgcolor="rgba(255,255,255,0.82)",
                bordercolor=clr,
                borderwidth=1,
            )

    fig.update_xaxes(title_text="UTM Easting (km, EPSG:32643)")
    fig.update_yaxes(title_text="UTM Northing (km, EPSG:32643)", scaleanchor="x", scaleratio=1)
    fig.update_layout(title="Copernicus GLO-30 Masked DEM & Candidate D Geographic Splits")
    return _apply_base_layout(fig, height=580)


def plot_split_terrain_comparison(blocks_df: pd.DataFrame) -> go.Figure:
    fig = make_subplots(rows=1, cols=2, subplot_titles=("Block Mean Elevation by Split", "Block Roughness by Split"))
    for split in ("train", "val", "test"):
        sub = blocks_df[blocks_df["split"] == split]
        clr = SPLIT_COLORS[split]
        fig.add_trace(
            go.Box(
                y=sub["elev_mean_m"],
                name=split.capitalize(),
                marker_color=clr,
                boxpoints="all",
                text=sub["id"],
                hovertemplate="%{text}<br>Mean Elev: %{y:.1f} m<extra></extra>",
                legendgroup=split,
            ),
            row=1, col=1,
        )
        fig.add_trace(
            go.Box(
                y=sub["roughness_m_px"],
                name=split.capitalize(),
                marker_color=clr,
                boxpoints="all",
                text=sub["id"],
                hovertemplate="%{text}<br>Roughness: %{y:.2f} m/px<extra></extra>",
                legendgroup=split,
                showlegend=False,
            ),
            row=1, col=2,
        )
    fig.update_yaxes(title_text="Elevation (m)", row=1, col=1)
    fig.update_yaxes(title_text="Roughness (m / pixel)", row=1, col=2)
    return _apply_base_layout(fig, height=400)


def plot_single_profile(profile: np.ndarray, spacing_m: float = 60.0, title: str = "Elevation Profile") -> go.Figure:
    dists = np.arange(len(profile)) * spacing_m
    fig = go.Figure()
    fig.add_trace(
        go.Scatter(
            x=dists,
            y=profile,
            mode="lines+markers",
            line=dict(color="#1D4ED8", width=2.4),
            marker=dict(size=4.5, color="#0F294A"),
            fill="tozeroy",
            fillcolor="rgba(29, 78, 216, 0.08)",
            name="Elevation",
            hovertemplate="Distance: %{x:.0f} m<br>Elevation: %{y:.2f} m<extra></extra>",
        )
    )
    fig.update_xaxes(title_text="Along-Track Distance (m)")
    fig.update_yaxes(title_text="Elevation (m)")
    fig.update_layout(title=title)
    return _apply_base_layout(fig, height=370)


def plot_heading_compass(active_heading_deg: int) -> go.Figure:
    """8-heading compass matching raster geometry (0°=East, 90°=South, 180°=West, 270°=North)."""
    angles = [i * 45 for i in range(8)]
    labels = ["0° (E)", "45° (SE)", "90° (S)", "135° (SW)", "180° (W)", "225° (NW)", "270° (N)", "315° (NE)"]
    fig = go.Figure()
    for ang in angles:
        is_active = ang == active_heading_deg
        fig.add_trace(
            go.Scatterpolar(
                r=[0, 1.0 if is_active else 0.72],
                theta=[ang, ang],
                mode="lines+markers",
                line=dict(color="#1D4ED8" if is_active else "#CBD5E1", width=4 if is_active else 2),
                marker=dict(size=10 if is_active else 6, color="#1D4ED8" if is_active else "#94A3B8"),
                showlegend=False,
                hovertemplate=f"Heading {ang}°<extra></extra>",
            )
        )
    fig.update_layout(
        template="plotly_white",
        height=310,
        margin=dict(l=35, r=35, t=42, b=30),
        title=f"Travel Heading: {active_heading_deg}°",
        polar=dict(
            radialaxis=dict(visible=False, range=[0, 1.15]),
            angularaxis=dict(
                tickmode="array",
                tickvals=angles,
                ticktext=labels,
                direction="clockwise",
                rotation=0,
            ),
        ),
    )
    return fig


def plot_profile_comparison(
    p1: np.ndarray,
    p2: np.ndarray,
    label1: str,
    label2: str,
    spacing_m: float = 60.0,
    mode: str = "Raw Elevation",
) -> go.Figure:
    dists = np.arange(len(p1)) * spacing_m
    fig = go.Figure()
    if mode == "Demeaned":
        y1 = p1 - np.mean(p1)
        y2 = p2 - np.mean(p2)
        ylabel = "Elevation Relative to Mean (m)"
    elif mode == "Difference (Profile A − Profile B)":
        diff = p1 - p2
        fig.add_trace(go.Scatter(x=dists, y=diff, mode="lines+markers", line=dict(color="#DC2626", width=2), name="Difference"))
        fig.add_hline(y=0.0, line_dash="dash", line_color="#64748B")
        fig.update_xaxes(title_text="Distance (m)")
        fig.update_yaxes(title_text="Elevation Difference (m)")
        fig.update_layout(title=f"Difference: {label1} − {label2}")
        return _apply_base_layout(fig, height=340)
    else:
        y1, y2 = p1, p2
        ylabel = "Elevation (m)"

    fig.add_trace(go.Scatter(x=dists, y=y1, mode="lines", line=dict(color="#1D4ED8", width=2.3), name=label1))
    fig.add_trace(go.Scatter(x=dists, y=y2, mode="lines", line=dict(color="#D97706", width=2.3, dash="dash"), name=label2))
    fig.update_xaxes(title_text="Distance (m)")
    fig.update_yaxes(title_text=ylabel)
    fig.update_layout(title=f"{mode} Comparison")
    return _apply_base_layout(fig, height=340)


def plot_noise_overlay_and_diff(clean: np.ndarray, degraded: np.ndarray, cond_name: str, spacing_m: float = 60.0) -> go.Figure:
    dists = np.arange(len(clean)) * spacing_m
    diff = degraded - clean
    fig = make_subplots(
        rows=2, cols=1, shared_xaxes=True, vertical_spacing=0.1, row_heights=[0.64, 0.36],
        subplot_titles=(f"Clean vs {format_condition_label(cond_name)}", "Degradation Residual (Degraded − Clean)")
    )
    fig.add_trace(go.Scatter(x=dists, y=clean, mode="lines", line=dict(color="#0F294A", width=2.4), name="Clean Query"), row=1, col=1)
    fig.add_trace(go.Scatter(x=dists, y=degraded, mode="lines+markers", line=dict(color="#DC2626", width=1.9), marker=dict(size=4), name="Degraded Query"), row=1, col=1)
    fig.add_trace(go.Bar(x=dists, y=diff, marker_color="#3B82F6", name="Residual (m)", showlegend=False), row=2, col=1)
    fig.add_hline(y=0.0, line_dash="dash", line_color="#64748B", row=2, col=1)
    fig.update_yaxes(title_text="Elevation (m)", row=1, col=1)
    fig.update_yaxes(title_text="Error (m)", row=2, col=1)
    fig.update_xaxes(title_text="Distance Along Profile (m)", row=2, col=1)
    return _apply_base_layout(fig, height=500)


def plot_baseline_metric_across_conditions(df_split: pd.DataFrame, metric: str, ylabel: str, title: str, scale_pct: bool = False, log_y: bool = False) -> go.Figure:
    sub = df_split[df_split["condition"].isin(COND_ORDER)].copy()
    fig = go.Figure()
    for algo in ALGO_ORDER:
        adf = sub[sub["algorithm"] == algo].set_index("condition").reindex(COND_ORDER)
        vals = adf[metric].values * (100.0 if scale_pct else 1.0)
        fig.add_trace(go.Bar(x=COND_ORDER, y=vals, name=ALGO_LABELS[algo], marker_color=ALGO_COLORS[algo]))
    fig.update_layout(barmode="group", title=title)
    fig.update_xaxes(tickangle=-25)
    fig.update_yaxes(title_text=ylabel, type="log" if log_y else "linear")
    return _apply_base_layout(fig, height=430)


def plot_clean_comparison(df_split: pd.DataFrame) -> go.Figure:
    clean = df_split[df_split["condition"] == "clean"].set_index("algorithm").reindex(ALGO_ORDER)
    rt = df_split.groupby("algorithm")["avg_query_runtime_ms"].mean().reindex(ALGO_ORDER)
    labels = [ALGO_LABELS[a] for a in ALGO_ORDER]
    fig = make_subplots(rows=1, cols=3, subplot_titles=("Clean Top-1 & Top-5 (%)", "Clean Top-1 by Roughness (%)", "Mean CPU Query Runtime (ms)"))
    fig.add_trace(go.Bar(x=labels, y=clean["top1_accuracy"] * 100, name="Top-1", marker_color="#1D4ED8"), row=1, col=1)
    fig.add_trace(go.Bar(x=labels, y=clean["top5_accuracy"] * 100, name="Top-5", marker_color="#93C5FD"), row=1, col=1)
    for col, nm, clr in [("top1_flat", "Flat", "#A7F3D0"), ("top1_moderate", "Moderate", "#10B981"), ("top1_rugged", "Rugged", "#047857")]:
        fig.add_trace(go.Bar(x=labels, y=clean[col] * 100, name=nm, marker_color=clr), row=1, col=2)
    fig.add_trace(go.Bar(x=labels, y=rt.values, marker_color=[ALGO_COLORS[a] for a in ALGO_ORDER], showlegend=False), row=1, col=3)
    fig.update_yaxes(range=[85, 102], title_text="Accuracy (%)", row=1, col=1)
    fig.update_yaxes(range=[85, 102], row=1, col=2)
    fig.update_yaxes(title_text="ms / query", row=1, col=3)
    return _apply_base_layout(fig, height=380)


def plot_robustness_sweeps(df_split: pd.DataFrame) -> go.Figure:
    sweeps = [
        ("Gaussian Noise", [("clean", 0), ("sigma1", 1), ("sigma2", 2), ("sigma5", 5), ("sigma10", 10), ("sigma20", 20)], "σ (m)"),
        ("Sparsification", [("clean", 100), ("keep75", 75), ("keep50", 50), ("keep25", 25)], "Kept (%)"),
        ("Elevation Bias (σ=2 m)", [("bias0", 0), ("bias5", 5), ("bias20", 20)], "Bias Std (m)"),
        ("Elevation Drift (σ=2 m)", [("drift0", 0), ("drift5", 5), ("drift20", 20)], "Drift Std (m)"),
    ]
    fig = make_subplots(rows=2, cols=2, subplot_titles=[s[0] for s in sweeps], vertical_spacing=0.16)
    positions = [(1, 1), (1, 2), (2, 1), (2, 2)]
    for (title, pairs, xlabel), (r, c) in zip(sweeps, positions):
        names = [p[0] for p in pairs]
        xs = [p[1] for p in pairs]
        for algo in ALGO_ORDER:
            sub = df_split[(df_split["algorithm"] == algo) & (df_split["condition"].isin(names))].set_index("condition").reindex(names)
            fig.add_trace(
                go.Scatter(
                    x=xs, y=sub["top1_accuracy"] * 100, mode="lines+markers",
                    name=ALGO_LABELS[algo], line=dict(color=ALGO_COLORS[algo], width=2.2),
                    legendgroup=algo, showlegend=(r == 1 and c == 1),
                ),
                row=r, col=c,
            )
        fig.update_xaxes(title_text=xlabel, autorange="reversed" if title == "Sparsification" else True, row=r, col=c)
        fig.update_yaxes(title_text="Top-1 (%)", range=[15, 103], row=r, col=c)
    return _apply_base_layout(fig, height=620)


def plot_matching_profiles(match_res: dict, spacing_m: float = 60.0) -> go.Figure:
    dists = np.arange(len(match_res["query_profile"])) * spacing_m
    fig = go.Figure()
    for cand in match_res["candidates"][1:]:
        fig.add_trace(
            go.Scatter(
                x=dists, y=cand["profile"], mode="lines",
                line=dict(color="#94A3B8", width=1.2, dash="dot"),
                name=f"Rank #{cand['rank']} ({cand['error_m']:.0f} m err)",
                opacity=0.75,
            )
        )
    fig.add_trace(
        go.Scatter(
            x=dists, y=match_res["clean_profile"], mode="lines",
            line=dict(color="#0F294A", width=2.4, dash="dash"),
            name="Clean Query (Ground Truth)",
        )
    )
    fig.add_trace(
        go.Scatter(
            x=dists, y=match_res["query_profile"], mode="lines+markers",
            line=dict(color="#DC2626", width=2.0), marker=dict(size=4),
            name=f"Observed Query ({match_res['condition']})",
        )
    )
    top1 = match_res["candidates"][0]
    fig.add_trace(
        go.Scatter(
            x=dists, y=top1["profile"], mode="lines",
            line=dict(color="#059669", width=2.6),
            name=f"Top-1 Match (score={top1['score']:.3f}, err={top1['error_m']:.1f} m)",
        )
    )
    fig.update_xaxes(title_text="Along-Track Distance (m)")
    fig.update_yaxes(title_text="Elevation (m)")
    fig.update_layout(title=f"Query vs Retrieved Reference Profiles ({ALGO_LABELS.get(match_res['algorithm'], match_res['algorithm'])})")
    return _apply_base_layout(fig, height=430)


def plot_matching_map(match_res: dict, dem_info: dict, blocks_df: pd.DataFrame) -> go.Figure:
    fig = plot_dem_and_blocks(dem_info, blocks_df, show_blocks=True)
    tf = dem_info["transform_tuple"]

    qe, qn = raster_xy_to_utm(match_res["query_xy"], tf)
    cand_xys = np.array([c["xy"] for c in match_res["candidates"]])
    ce, cn = raster_xy_to_utm(cand_xys, tf)

    # Top-5 candidates
    fig.add_trace(
        go.Scatter(
            x=ce[1:] / 1000.0, y=cn[1:] / 1000.0, mode="markers",
            marker=dict(size=10, color="#F59E0B", symbol="circle", line=dict(color="#0F294A", width=1)),
            name="Ranks #2–#5",
            text=[f"Rank #{c['rank']}: err={c['error_m']:.1f} m" for c in match_res["candidates"][1:]],
            hovertemplate="%{text}<br>E: %{x:.2f} km, N: %{y:.2f} km<extra></extra>",
        )
    )
    # Top-1 retrieved location
    fig.add_trace(
        go.Scatter(
            x=[ce[0] / 1000.0], y=[cn[0] / 1000.0], mode="markers",
            marker=dict(size=14, color="#10B981", symbol="diamond", line=dict(color="#0F294A", width=1.5)),
            name=f"Top-1 Predicted (err={match_res['top1_error_m']:.1f} m)",
        )
    )
    # Actual query location
    fig.add_trace(
        go.Scatter(
            x=[qe[0] / 1000.0], y=[qn[0] / 1000.0], mode="markers",
            marker=dict(size=15, color="#DC2626", symbol="star", line=dict(color="white", width=1)),
            name="Actual Query Location",
        )
    )
    fig.update_layout(title=f"Predicted vs Actual Location on {match_res['split'].capitalize()} Blocks (UTM Zone 43N)")
    return _apply_base_layout(fig, height=500)

