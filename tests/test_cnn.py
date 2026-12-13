"""Correctness tests for the CNN pipeline: sampler geometry, augmentation, encoder and losses."""

import numpy as np
import torch

from src.cnn_utils import (AugConfig, BlockSampler, CosineClassifier, MARGIN, TerrainEncoder, augment, cosine_topk,
                           profile_features, sparsify_interp, symmetric_info_nce)
from src.trajectories import HEADINGS, load_blocks, sample_profiles

DEV = torch.device("cpu")


def test_gpu_sampler_matches_reference_sampler():
    """BlockSampler must reproduce trajectories.sample_profiles (the generator of the DB) exactly."""
    blocks = load_blocks("val")
    s = BlockSampler([b["arr"] for b in blocks], DEV)
    rng = np.random.default_rng(0)
    n = 400
    bi = rng.integers(0, len(blocks), n)
    r = rng.uniform(MARGIN, 700 - MARGIN, n)
    c = rng.uniform(MARGIN, 700 - MARGIN, n)
    h = rng.integers(0, 8, n)
    got = s.profiles(torch.tensor(bi), torch.tensor(r, dtype=torch.float32), torch.tensor(c, dtype=torch.float32),
                     torch.tensor(h)).numpy()
    for k in range(n):
        ref, ok = sample_profiles(blocks[bi[k]]["arr"], r[k:k + 1], c[k:k + 1], HEADINGS[h[k:k + 1]])
        if ok[0]:
            assert np.allclose(got[k], ref[0], atol=0.05), f"profile {k} differs"


def test_sampler_reproduces_database_entries():
    """Profiles at database grid starts equal the stored database profiles."""
    import json
    from src.dem_utils import PROJECT_ROOT
    d = np.load(PROJECT_ROOT / "data/processed/region2_dataset.npz")
    blocks = load_blocks("test")
    s = BlockSampler([b["arr"] for b in blocks], DEV)
    idx = np.random.default_rng(1).integers(0, len(d["test_db_X"]), 200)
    bid = d["test_db_block"][idx]
    xy = d["test_db_xy"][idx]
    r = xy[:, 0] / 30.0 - np.array([blocks[i]["row"] for i in bid])
    c = xy[:, 1] / 30.0 - np.array([blocks[i]["col"] for i in bid])
    got = s.profiles(torch.tensor(bid), torch.tensor(r, dtype=torch.float32), torch.tensor(c, dtype=torch.float32),
                     torch.tensor(d["test_db_head"][idx])).numpy()
    assert np.allclose(got, d["test_db_X"][idx], atol=0.05)


def test_sparsify_keeps_endpoints_and_count():
    g = torch.Generator().manual_seed(0)
    x = torch.randn(50, 64).cumsum(1)
    keep = torch.full((50,), 0.25)
    y = sparsify_interp(x, keep, g)
    assert torch.allclose(y[:, 0], x[:, 0]) and torch.allclose(y[:, -1], x[:, -1])
    exact = (y == x).sum(1)
    assert (exact >= 16).all()  # 16 kept samples (interpolated ones may coincide by chance)
    # interpolated values lie between neighbours: a linear ramp is reproduced exactly
    ramp = torch.linspace(0, 63, 64).repeat(10, 1)
    assert torch.allclose(sparsify_interp(ramp, torch.full((10,), 0.3), g), ramp, atol=1e-4)


def test_augment_none_is_identity_and_full_changes_input():
    g = torch.Generator().manual_seed(0)
    x = torch.randn(32, 64) * 50 + 400
    assert torch.equal(augment(x, AugConfig.preset("none"), g), x)
    y = augment(x, AugConfig(p_noise=1.0, p_bias=1.0, p_drift=1.0, p_sparse=1.0), g)
    assert y.shape == x.shape and not torch.allclose(y, x) and torch.isfinite(y).all()


def test_features_are_bias_invariant():
    x = torch.randn(8, 64) * 30 + 500
    for mode in ("amp", "shape", "dual"):
        assert torch.allclose(profile_features(x, mode), profile_features(x + 123.0, mode), atol=1e-4)


def test_encoder_shapes_and_normalisation():
    m = TerrainEncoder(in_ch=2, emb_dim=64).eval()
    z = m(profile_features(torch.randn(10, 64) * 20, "dual"))
    assert z.shape == (10, 64)
    assert torch.allclose(z.norm(dim=1), torch.ones(10), atol=1e-5)


def test_info_nce_prefers_aligned_pairs_and_masks_false_negatives():
    z = torch.nn.functional.normalize(torch.randn(16, 8), dim=1)
    aligned = symmetric_info_nce(z, z, 0.1)
    shuffled = symmetric_info_nce(z, z[torch.randperm(16)], 0.1)
    assert aligned < shuffled
    fn = torch.zeros(16, 16, dtype=torch.bool)
    fn[0, 1] = fn[1, 0] = True
    z2 = z.clone()
    z2[1] = z[0]
    assert symmetric_info_nce(z, z2, 0.1, fn) < symmetric_info_nce(z, z2, 0.1)


def test_cosine_classifier_and_topk():
    head = CosineClassifier(8, 5)
    z = torch.nn.functional.normalize(torch.randn(4, 8), dim=1)
    assert torch.isfinite(head(z, torch.tensor([0, 1, 2, 3])))
    db = torch.eye(6)
    idx, sc = cosine_topk(db[[2, 4]], db, k=1)
    assert idx[:, 0].tolist() == [2, 4] and np.allclose(sc, 1.0)
