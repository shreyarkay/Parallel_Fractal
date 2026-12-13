"""Page 5 — Conventional Baseline Performance (Phase 4 Results)."""

import streamlit as st

from dashboard.utils.data_loader import get_baseline_results
from dashboard.utils.formatters import ALGO_LABELS, format_condition_label, render_kpi_card, render_page_header
from dashboard.utils.metrics import derive_baseline_observations
from dashboard.utils.visualizations import (
    plot_baseline_metric_across_conditions,
    plot_clean_comparison,
    plot_robustness_sweeps,
)


def render() -> None:
    render_page_header(
        "Conventional Baseline Performance (Phase 4)",
        "Full 3,000-query Candidate D evaluation of Raw MSE, Demeaned MSE, NCC, and Demeaned MAD.",
    )

    c1, c2, c3 = st.columns([1.0, 1.3, 1.3])
    with c1:
        split_label = st.selectbox("Evaluation Split", ["Test", "Validation"])
        split = "test" if split_label == "Test" else "val"
    df_split = get_baseline_results(split)

    conds = list(df_split["condition"].unique())
    algos = list(df_split["algorithm"].unique())
    with c2:
        selected_cond = st.selectbox("Noise Condition", conds, format_func=format_condition_label)
    with c3:
        selected_algo = st.selectbox("Algorithm (for KPI Cards)", algos, format_func=lambda a: ALGO_LABELS.get(a, a))

    row = df_split[(df_split["condition"] == selected_cond) & (df_split["algorithm"] == selected_algo)].iloc[0]

    k1, k2, k3, k4 = st.columns(4)
    with k1:
        render_kpi_card("Top-1 Accuracy", f"{row['top1_accuracy']*100:.2f}%", f"Tol <= {int(row['tol_m'])} m (N={int(row['n_queries']):,})")
    with k2:
        render_kpi_card("Top-5 Accuracy", f"{row['top5_accuracy']*100:.2f}%", f"DB size: {int(row['db_size']):,}")
    with k3:
        render_kpi_card("Median / Mean Error", f"{row['median_localization_error_m']:.1f} / {row['mean_localization_error_m']:.1f} m", f"P90: {row['p90_localization_error_m']:.1f} m")
    with k4:
        render_kpi_card("RMSE / Avg Runtime", f"{row['rmse_localization_error_m']:.1f} m", f"{row['avg_query_runtime_ms']:.2f} ms / query")

    st.subheader("Condition Comparison Table")
    cond_table = df_split[df_split["condition"] == selected_cond][
        [
            "algorithm", "top1_accuracy", "top5_accuracy",
            "median_localization_error_m", "mean_localization_error_m",
            "rmse_localization_error_m", "p90_localization_error_m",
            "top1_flat", "top1_moderate", "top1_rugged", "avg_query_runtime_ms",
        ]
    ].copy()
    cond_table["algorithm"] = cond_table["algorithm"].map(lambda a: ALGO_LABELS.get(a, a))
    for pct_col in ["top1_accuracy", "top5_accuracy", "top1_flat", "top1_moderate", "top1_rugged"]:
        cond_table[pct_col] = (cond_table[pct_col] * 100.0).round(2)
    for num_col in ["median_localization_error_m", "mean_localization_error_m", "rmse_localization_error_m", "p90_localization_error_m", "avg_query_runtime_ms"]:
        cond_table[num_col] = cond_table[num_col].round(2)
    cond_table.columns = [
        "Algorithm", "Top-1 (%)", "Top-5 (%)", "Median Err (m)", "Mean Err (m)",
        "RMSE (m)", "P90 Err (m)", "Flat Top-1 (%)", "Moderate Top-1 (%)", "Rugged Top-1 (%)", "Runtime (ms/q)",
    ]
    st.dataframe(cond_table, width="stretch", hide_index=True)

    st.subheader("Data-Driven Observations")
    for item in derive_baseline_observations(df_split, selected_cond):
        st.markdown(f"- {item}")

    st.subheader("Research Visualizations")
    t1, t2, t3, t4, t5 = st.tabs([
        "Top-1 Accuracy", "Top-5 Accuracy", "Localization Error", "Clean Comparison", "Robustness Sweeps"
    ])
    with t1:
        st.plotly_chart(
            plot_baseline_metric_across_conditions(
                df_split, "top1_accuracy", "Top-1 Accuracy (%)",
                f"{split_label} Top-1 Localization Accuracy Across Conditions (tol=150 m)", scale_pct=True,
            ),
            width="stretch",
        )
    with t2:
        st.plotly_chart(
            plot_baseline_metric_across_conditions(
                df_split, "top5_accuracy", "Top-5 Accuracy (%)",
                f"{split_label} Top-5 Localization Accuracy Across Conditions (tol=150 m)", scale_pct=True,
            ),
            width="stretch",
        )
    with t3:
        log_err = st.checkbox("Use log scale for error axis", value=True)
        st.plotly_chart(
            plot_baseline_metric_across_conditions(
                df_split, "median_localization_error_m", "Median Localization Error (m)",
                f"{split_label} Median Localization Error Across Conditions", log_y=log_err,
            ),
            width="stretch",
        )
    with t4:
        st.plotly_chart(plot_clean_comparison(df_split), width="stretch")
    with t5:
        st.plotly_chart(plot_robustness_sweeps(df_split), width="stretch")
