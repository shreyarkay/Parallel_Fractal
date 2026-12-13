"""TerrainMatch HTTP API and static web host.

    python -m uvicorn server.main:app --port 8765
"""

from __future__ import annotations

import threading
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from server.engine import BASELINES, ROOT, Engine

app = FastAPI(title="TerrainMatch", version="3.0")
app.add_middleware(GZipMiddleware, minimum_size=2048)
engine = Engine()
_ready = {"state": "starting"}


def _warm() -> None:
    try:
        engine.warmup()
        _ready["state"] = "ready"
    except Exception as exc:  # surfaced through /api/status
        _ready["state"] = f"error: {exc}"


@app.on_event("startup")
def startup() -> None:
    threading.Thread(target=_warm, daemon=True).start()


class Noise(BaseModel):
    sigma: float = Field(0, ge=0, le=100)
    bias: float = Field(0, ge=0, le=200)
    drift: float = Field(0, ge=0, le=200)
    keep: float = Field(1.0, ge=0.05, le=1.0)
    seed: int = 0


class MatchRequest(BaseModel):
    split: str = "test"
    index: int = Field(0, ge=0)
    condition: str | None = None
    noise: Noise | None = None
    methods: list[str] | None = None
    maps: list[str] | None = None


def _split(split: str) -> str:
    if split not in ("val", "test"):
        raise HTTPException(400, "split must be 'val' or 'test'")
    return split


@app.get("/api/status")
def status() -> dict:
    return {"state": _ready["state"], "device": str(engine.device), "models": engine.available_models(),
            "methods": list(BASELINES) + [f"cnn_{m}" for m in engine.available_models()]}


@app.get("/api/queries")
def queries(split: str = "test") -> dict:
    return engine.query_index(_split(split))


@app.get("/api/profile")
def profile(row: float, col: float, heading: int = Query(0, ge=0, le=7)) -> dict:
    if not (0 <= row < engine.dem.shape[0] and 0 <= col < engine.dem.shape[1]):
        raise HTTPException(400, "start outside the raster")
    return engine.extract_profile(row, col, heading)


@app.post("/api/match")
def match(req: MatchRequest) -> dict:
    split = _split(req.split)
    if req.index >= len(engine.split_arrays(split)["q_X"]):
        raise HTTPException(400, "query index out of range")
    try:
        return engine.match(split, req.index, req.condition, req.noise.model_dump() if req.noise else None,
                            req.methods, req.maps)
    except (KeyError, ValueError, FileNotFoundError) as exc:
        raise HTTPException(400, str(exc)) from exc


class FlightRequest(BaseModel):
    row: float
    col: float
    heading: int = Field(0, ge=0, le=7)
    length_km: float = Field(3.78, ge=3.7, le=30)
    condition: str | None = "combined"
    seed: int = 0
    methods: list[str] | None = None


@app.get("/api/room")
def room(row: float, col: float) -> dict:
    """How far a flight starting here can go on each of the 8 headings without leaving the test area."""
    return {"rooms": [engine.flight_room(row, col, h)["max_km"] for h in range(8)]}


@app.post("/api/flight")
def flight(req: FlightRequest) -> dict:
    try:
        return engine.flight(req.row, req.col, req.heading, req.length_km, req.condition, req.seed, req.methods)
    except (KeyError, ValueError, FileNotFoundError) as exc:
        raise HTTPException(400, str(exc)) from exc


@app.get("/api/results")
def results() -> dict:
    return engine.results_table()


@app.get("/api/training")
def training() -> dict:
    return engine.training()


@app.get("/api/predictions")
def predictions(split: str = "test", condition: str = "combined") -> dict:
    return engine.predictions(_split(split), condition)


@app.get("/api/embedding")
def embedding() -> dict:
    proj = engine.embedding_projection()
    if proj is None:
        raise HTTPException(404, "embedding projection not built; run src/embedding_projection.py")
    return proj


# ---------------- static single-page app ----------------
DIST = ROOT / "web" / "dist"
if DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")
    app.mount("/data", StaticFiles(directory=DIST / "data"), name="data")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = DIST / path
        if path and f.is_file() and DIST in f.resolve().parents:
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
