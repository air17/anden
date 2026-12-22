# Development

```sh
make dev                               # http://localhost:8789/
make MODE=dev logs
make MODE=dev down
ANDEN_DEV_DATA=live make dev           # work on the real HTTP/application path
```

Make uses project `anden-dev`, port 8789, independent named volumes and a local image. Do not select a production project or bind private data into dev. The checkout is mounted read-only in /app; save your changes on the host. A stdlib supervisor restarts the server when a Python source changes. Reload the page for HTML/CSS/JS changes; no image rebuild is required. If a browser is still showing an old PWA shell, use a fresh local profile or disable its service worker. Changes to dependencies/Dockerfile still require rebuilding.

**Offline fixture mode** is a board development harness, not a second production backend: it serves the real Metro/Cercanías pages and reuses the reduced Metro Drupal/Renfe board samples and parsers from the test suite. Open the two boards or query `/api/arrivals?fixture=unavailable` and `/api/renfe/arrivals?fixture=stale`. The dates and arrivals are examples, not current travel information. No operator, LLM or maintenance job runs in this mode. Signed admin, live polling and push endpoints require live backend mode. To also run the worker in live dev mode, set `COMPOSE_PROFILES=live-maintenance ANDEN_DEV_DATA=live make dev`.

**Test:** Install Python 3.11+ with venv, Node 20+ and npm, Docker, Bash and Make. `make test` runs the deterministic Python and Node suites, fixture-based Chromium tests, image and Compose smoke tests including state restore. The first run downloads dev dependencies, Chromium, Caddy and base images, so provision these before going offline. On minimal Linux install Playwright's system dependencies (`npx playwright install-deps chromium`). The optional broader browser suite includes live-operator tests and is not a PR gate; run a local real server and `APP_URL=http://localhost:8788 npx playwright test --config playwright.config.cjs`. For signed enrollment use `python3 test_device_browser.py` with its local fixtures.

Without Docker: create a Python virtualenv, install requirements.txt, then `python server.py` (127.0.0.1:8787). This does not start the maintenance worker or private admin state.
