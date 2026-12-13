"""Start TerrainMatch with one command.

    python run.py              # build what is missing, start the server, open the browser
    python run.py --no-browser --port 8765
    python run.py --rebuild-web

Missing artefacts are regenerated deterministically:
  data/processed/region2_dataset.npz   <- src/trajectories.py   (fixed seeds)
  web/public/data/*                    <- src/build_assets.py
  web/dist/                            <- npm run build (needs Node.js; skipped if a build exists)
Trained checkpoints live in results/runs/; train them with src/train.py if absent.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def step(msg: str) -> None:
    print(f"\033[38;5;66m▸\033[0m {msg}", flush=True)


def run(cmd: list[str], cwd: Path = ROOT) -> None:
    subprocess.run(cmd, cwd=cwd, check=True, shell=(sys.platform == "win32" and cmd[0] in ("npm", "npx")))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--rebuild-web", action="store_true")
    args = ap.parse_args()

    if not (ROOT / "data/processed/region2_dataset.npz").is_file():
        step("Generating profile dataset (src/trajectories.py, ~1 min)")
        run([sys.executable, "src/trajectories.py"])
    if not (ROOT / "web/public/data/meta.json").is_file():
        step("Rendering terrain assets (src/build_assets.py)")
        run([sys.executable, "src/build_assets.py"])
    dist = ROOT / "web/dist/index.html"
    if args.rebuild_web or not dist.is_file():
        if shutil.which("npm") is None:
            sys.exit("web/dist is missing and Node.js (npm) is not installed: install Node 20+ or copy a built web/dist.")
        if not (ROOT / "web/node_modules").is_dir():
            step("Installing frontend dependencies (npm ci)")
            run(["npm", "ci"], ROOT / "web")
        step("Building frontend (npm run build)")
        run(["npm", "run", "build"], ROOT / "web")
    runs = [p.parent.name for p in (ROOT / "results/runs").glob("*/model.pt")]
    if not runs:
        step("No trained encoders found: learned methods will be unavailable until src/train.py is run")

    url = f"http://{args.host}:{args.port}"
    step(f"Starting TerrainMatch at {url}")
    if not args.no_browser:
        threading.Thread(target=lambda: (time.sleep(2.5), webbrowser.open(url)), daemon=True).start()
    import uvicorn
    sys.path.insert(0, str(ROOT))
    uvicorn.run("server.main:app", host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
