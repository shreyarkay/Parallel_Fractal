#!/usr/bin/env bash
# run.sh - runs the project inside the virtual environment.
#   ./run.sh                     everything: build, images, benchmark, report
#   ./run.sh --preset quick      smaller/faster run
#   ./run.sh render | check | build | bench | report | clean
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
    echo "Not set up yet - run ./setup.sh first."
    exit 1
fi
exec .venv/bin/python tools/hpc.py "$@"
