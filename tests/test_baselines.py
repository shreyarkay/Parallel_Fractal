"""Mathematical, dataset integrity, and brute-force consistency tests for Phase 4 baselines."""

import numpy as np

from src.baselines import METHODS, compute_metrics, prepare_db, search
from src.dem_utils import PROJECT_ROOT, load_project_config


def _brute_force_scores(q: np.ndarray, db: np.ndarray, method: str) -> np.ndarray:
    """Explicit unchunked float64 NumPy reference implementation for verification."""
    q64 = q.astype(np.float64)
    db64 = db.astype(np.float64)
    if method == "mse_raw":
        return ((q64[:, None, :] - db64[None, :, :]) ** 2).mean(axis=2)
    qc = q64 - q64.mean(axis=1, keepdims=True)
    dc = db64 - db64.mean(axis=1, keepdims=True)
    if method == "mse_demean":
        return ((qc[:, None, :] - dc[None, :, :]) ** 2).mean(axis=2)
    if method == "mad_demean":
        return np.abs(qc[:, None, :] - dc[None, :, :]).mean(axis=2)
    if method == "ncc":
        qn = np.linalg.norm(qc, axis=1, keepdims=True)
        dn = np.linalg.norm(dc, axis=1, keepdims=True)
        denom = qn @ dn.T
        num = qc @ dc.T
        return np.where(denom > 1e-8, num / np.maximum(denom, 1e-8), 0.0)
    raise ValueError(method)


def test_mathematical_definitions() -> None:
    rng = np.random.default_rng(123)
    db = rng.normal(500.0, 25.0, (12, 64)).astype(np.float32)
    # Inject exact constant and near-constant profiles into DB
    db[3] = 300.0
    db[7] = 300.0 + 1e-11
    # Queries: shifted copy of db[2], scaled+shifted copy of db[5], constant profile, near-constant
    q = np.stack(
        [
            db[2] + 50.0,                    # constant offset -> exact match for demeaned methods, penalized for mse_raw
            (db[5] - db[5].mean()) * 3.0 + 900.0,  # scaled & shifted -> NCC=1.0
            np.full(64, 420.0, dtype=np.float32),  # zero variance
            np.full(64, 420.0, dtype=np.float32) + np.linspace(0, 1e-10, 64, dtype=np.float32),
        ]
    )

    prep = prepare_db(db)
    for method in METHODS:
        idx, scores = search(q, prep, method=method, k=5, q_chunk=2, db_chunk=5)
        ref = _brute_force_scores(q, db, method)
        assert not np.isnan(scores).any() and not np.isinf(scores).any(), f"Invalid scores in {method}"

        # Verify exact numerical values against brute-force reference
        for qi in range(len(q)):
            expected_order = np.argsort(-ref[qi] if method == "ncc" else ref[qi], kind="stable")[:5]
            # Compare Top-1 (and exact score values for non-tied rows)
            assert np.allclose(scores[qi], ref[qi, idx[qi]], atol=1e-4), f"Score mismatch {method} q={qi}"
            if qi < 2:
                assert idx[qi, 0] == expected_order[0], f"Top-1 mismatch {method} q={qi}: {idx[qi,0]} vs {expected_order[0]}"

        # Verify semantic properties
        if method in ("mse_demean", "ncc", "mad_demean"):
            assert idx[0, 0] == 2, f"{method} failed bias-invariance on q[0]"
        if method == "ncc":
            assert idx[1, 0] == 5 and abs(scores[1, 0] - 1.0) < 1e-6, "NCC failed scale+shift invariance"
            # Constant query must yield NCC=0.0 across all DB entries
            assert np.allclose(scores[2], 0.0, atol=1e-7), f"Constant query NCC != 0: {scores[2]}"
            assert np.allclose(scores[3], 0.0, atol=1e-7), f"Near-constant query NCC != 0: {scores[3]}"
            # Verify NCC equals cosine similarity of demeaned profiles on normal query q[0]
            q0c = q[0] - q[0].mean()
            d2c = db[2] - db[2].mean()
            cos_sim = float(np.dot(q0c, d2c) / (np.linalg.norm(q0c) * np.linalg.norm(d2c)))
            assert abs(scores[0, 0] - cos_sim) < 1e-6
    print("PASS mathematical definitions, ranking directions, and zero-variance tests")


def test_dataset_and_chunk_consistency() -> None:
    cfg = load_project_config()
    proc_dir = PROJECT_ROOT / cfg["paths"]["processed_data_dir"]
    d = np.load(proc_dir / f"{cfg['main_dataset']}_dataset.npz")
    c = np.load(proc_dir / f"{cfg['main_dataset']}_conditions.npz")

    for split in ("val", "test"):
        q = d[f"{split}_q_X"]
        db = d[f"{split}_db_X"]
        assert q.shape == (3000, 64)
        assert db.shape == (295704, 64)
        assert not np.isnan(q).any() and not np.isinf(q).any()
        assert not np.isnan(db).any() and not np.isinf(db).any()
        conds = [k for k in c.files if k.startswith(f"{split}_")]
        assert len(conds) == 18
        for k in conds:
            assert c[k].shape == (3000, 64)
            assert not np.isnan(c[k]).any() and not np.isinf(c[k]).any()

    # Check brute-force consistency on 15 queries against 5,000 DB entries (clean + sigma5)
    q_sub = d["test_q_X"][:15].copy()
    db_sub = d["test_db_X"][:5000].copy()
    q_orig = q_sub.copy()
    db_orig = db_sub.copy()
    prep_sub = prepare_db(db_sub)
    for method in METHODS:
        idx_chunked, sc_chunked = search(q_sub, prep_sub, method=method, k=5, q_chunk=4, db_chunk=1100)
        ref = _brute_force_scores(q_sub, db_sub, method)
        for qi in range(len(q_sub)):
            order = np.argsort(-ref[qi] if method == "ncc" else ref[qi], kind="stable")[:5]
            assert np.array_equal(idx_chunked[qi], order), f"Brute-force Top-5 mismatch {method} q={qi}"
            assert np.allclose(sc_chunked[qi], ref[qi, order], atol=1e-4)

    # Ensure inputs were not mutated in place
    assert np.array_equal(q_sub, q_orig) and np.array_equal(db_sub, db_orig)

    # Verify DB chunking invariance on full 295,704 test DB for 20 queries
    prep_full = prepare_db(d["test_db_X"])
    q_20 = c["test_sigma5"][:20]
    for method in METHODS:
        idx_a, _ = search(q_20, prep_full, method=method, k=5, q_chunk=10, db_chunk=32768)
        idx_b, _ = search(q_20, prep_full, method=method, k=5, q_chunk=20, db_chunk=295704)
        assert np.array_equal(idx_a, idx_b), f"Chunk-size invariance failed for {method}"

    # Verify metrics sanity on synthetic coordinates
    q_xy = np.array([[0.0, 0.0], [1000.0, 1000.0]], dtype=np.float32)
    db_xy = np.array([[100.0, 0.0], [200.0, 0.0], [1000.0, 1000.0], [1500.0, 1500.0]], dtype=np.float32)
    idx_m = np.array([[0, 1], [3, 2]])
    res = compute_metrics(idx_m, q_xy, db_xy, tol_m=150.0, bins={"flat": np.array([True, False]), "rugged": np.array([False, True])})
    assert res["top1_accuracy"] == 0.5 and res["top5_accuracy"] == 1.0
    print("PASS dataset integrity, no-mutation, brute-force match, and full-DB chunk invariance")


if __name__ == "__main__":
    test_mathematical_definitions()
    test_dataset_and_chunk_consistency()
    print("ALL PHASE 4 BASELINE TESTS PASSED")

