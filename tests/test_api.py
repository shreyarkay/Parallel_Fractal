"""Integration tests for the FastAPI backend (server/main.py) against the real dataset."""

import math

import pytest
from fastapi.testclient import TestClient

from server.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_status(client):
    r = client.get("/api/status")
    assert r.status_code == 200
    s = r.json()
    assert "mse_raw" in s["methods"]
    assert isinstance(s["models"], list)


def test_queries_index(client):
    q = client.get("/api/queries?split=test").json()
    assert len(q["roughness"]) == 3000
    t1, t2 = q["tertiles"]
    assert t1 < t2


def test_profile_extraction(client):
    r = client.get("/api/profile?row=1450&col=2380&heading=0").json()
    assert r["valid"] and len(r["profile"]) == 64
    assert all(isinstance(v, (int, float)) for v in r["profile"])


def test_match_clean_classic_hits(client):
    body = {"split": "test", "index": 0, "condition": "clean", "methods": ["mse_raw", "mse_demean"], "maps": []}
    r = client.post("/api/match", json=body)
    assert r.status_code == 200
    m = r.json()
    assert len(m["query"]) == 64
    for res in m["results"].values():
        assert res["error_m"] >= 0
        assert len(res["top"]) == 5
    # clean query 0 is located by raw MSE (verified earlier against the evaluation pipeline)
    res = m["results"]["mse_raw"]
    assert res["hit"] and res["error_m"] <= 150


def test_match_custom_noise_is_deterministic(client):
    body = {"split": "test", "index": 5, "methods": ["mse_demean"], "maps": [],
            "noise": {"sigma": 10, "bias": 5, "drift": 5, "keep": 0.5, "seed": 7}}
    a = client.post("/api/match", json=body).json()
    b = client.post("/api/match", json=body).json()
    assert a["query"] == b["query"]
    assert a["query"] != a["clean"]
    nan_count = sum(v is None for v in a["query"])
    assert nan_count == 0  # sparse samples are interpolated, as in the evaluation pipeline


def test_results_contain_baselines_and_no_nan(client):
    res = client.get("/api/results").json()
    rows = res["rows"]
    algs = {r["algorithm"] for r in rows}
    assert {"mse_raw", "mse_demean", "ncc", "mad_demean"} <= algs
    for r in rows:
        for v in r.values():
            assert not (isinstance(v, float) and math.isnan(v))
        assert 0.0 <= r["top1_accuracy"] <= 1.0


def test_predictions_shape(client):
    p = client.get("/api/predictions?split=test&condition=clean").json()
    assert "mse_raw" in p
    assert len(p["mse_raw"]["err"]) == 3000 and len(p["mse_raw"]["margin"]) == 3000


def test_bad_request_rejected(client):
    assert client.post("/api/match", json={"split": "nope", "index": 0}).status_code in (400, 422)
