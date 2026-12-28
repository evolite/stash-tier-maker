#!/bin/sh
# Run after scripts/build.py from the project root.
set -eu
python3 -m unittest discover -s tests
node --test tests/*.test.mjs
python3 tests/runtime_check.py
