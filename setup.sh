#!/usr/bin/env bash
# setup.sh - one-time setup on Linux / WSL / macOS / Google Colab.
#   1. Python virtual environment in .venv (numpy, matplotlib, pillow)
#   2. checks for g++ with OpenMP (and optionally MPI)
#   3. builds the programs
set -e
cd "$(dirname "$0")"

echo "== 1/3  Python virtual environment"
PY=$(command -v python3 || command -v python || true)
if [ -z "$PY" ]; then
    echo "python3 not found. Ubuntu/WSL: sudo apt install python3 python3-venv   macOS: brew install python"
    exit 1
fi
if [ ! -x .venv/bin/python ]; then
    if ! "$PY" -m venv .venv; then
        echo "could not create venv. Ubuntu/WSL: sudo apt install python3-venv"
        exit 1
    fi
fi
.venv/bin/python -m pip install --disable-pip-version-check -q -r requirements.txt
echo "  OK  .venv ready"

echo "== 2/3  C++ compiler (required) and MPI (optional)"
if ! .venv/bin/python tools/hpc.py check; then
    echo
    echo "Install a compiler, then run ./setup.sh again:"
    echo "  Ubuntu/WSL/Colab : sudo apt install -y g++            (MPI: sudo apt install -y libopenmpi-dev openmpi-bin)"
    echo "  Fedora           : sudo dnf install -y gcc-c++        (MPI: sudo dnf install -y openmpi-devel)"
    echo "  macOS            : brew install gcc                   (MPI: brew install open-mpi)"
    exit 1
fi

echo "== 3/3  Build"
.venv/bin/python tools/hpc.py build
echo
echo "Setup complete. Now run:  ./run.sh     (quick test: ./run.sh --preset quick)"
