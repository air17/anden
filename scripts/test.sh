#!/usr/bin/env bash
set -euo pipefail
# All deterministic PR checks; live upstream/browser scenarios remain opt-in.
python3 -m venv .venv-test
. .venv-test/bin/activate
python -m pip install -r requirements.txt
python -m unittest discover -v -p 'test_*.py'
node --test test_*.mjs
npm ci
npx playwright install chromium
npx playwright test --config playwright.fixtures.cjs
docker build -t anden-selftest:local .
bash tests/container-smoke.sh anden-selftest:local
bash tests/compose-smoke.sh anden-selftest:local
