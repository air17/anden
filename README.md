# Andén

**Your next train in Madrid.** A lightweight, mobile-first PWA for Metro de Madrid and Cercanías Madrid, with clear source freshness, line filters, and an offline snapshot when you lose connectivity.

**[Open Andén →](https://anden.air17.eu.org)** · [Metro](https://anden.air17.eu.org/) · [Cercanías](https://anden.air17.eu.org/renfe/) · [Report an issue](https://github.com/air17/anden/issues)

<p align="center">
  <img src="docs/screenshots/metro.png" width="310" alt="Andén Metro page on a phone">
  <img src="docs/screenshots/cercanias.png" width="310" alt="Andén Cercanías page on a phone">
</p>

## Private maintenance and background data

The public app does not need an account. When running the production service, set `ANDEN_STATE` to the private 0700 service directory outside the web root and `ANDEN_ORIGIN` to the exact HTTPS origin. Run `sudo docker exec anden-api python admin_control.py issue` on the host to mint a **private** 24-hour enrollment link. Never put its output in logs or source control. Open in the intended browser, not a transient webview, and confirm once. The fragment is stripped from the URL before enrollment. Opening a replacement invitation and confirming it revokes the previous key. An unused invitation can be invalidated by issuing another one. The footer control is shown only after verification.

The browser keeps a non-exportable Web Crypto P-256 private key in IndexedDB. The server stores its public key and prevents replay of signed, short-lived, action-specific requests. This is browser-profile binding, not hardware attestation. Clearing site data, private browsing and changing browsers may require a new invitation. Keep the system clock accurate. The standalone `/admin/` panel is in Russian. The HTML shell itself is public, but showing controls and reading status require verification. The worker does not cache admin navigation. It can refresh catalogues, train schedules, incidents, and the arrivals cache. The API writes fixed refresh markers to `/requests`; only the separate maintenance container runs the two predefined cache updates. This private enrollment does not request notification permission. Optional passenger alerts are separate (see below).

Browser test for the full enrollment flow: `python3 test_device_browser.py` uses a temporary state directory and local origin. Never test a real invitation in an automated browser. Production generates cache and asset versions automatically. `ANDEN_CATALOGUES` defaults to `/var/cache/anden-catalogues/catalogues.json`. The service reloads successful replacements without restarting; bundled station data is the initial fallback. Catalogues are refreshed on page load and hourly while the board is open.

### Incident analysis, scheduling and history

On the enrolled device, use the footer → **Управление** → DeepSeek Flash. The API key is sent to `/api/admin` only in the signed `saveKey` POST body. It is not the browser signing key. The server stores it **unencrypted** in `$ANDEN_STATE/deepseek.key` (0600 under 0700, outside the web root). Protect backups accordingly. Status contains a boolean, never the key. Saving checks format, not balance or provider access. Replace or delete it on the same page. Revoke a compromised key with DeepSeek.

There are two ways to update the same incident schedule:

- **Manual:** the signed `analyze` action uses DeepSeek Flash (`deepseek-flash`, JSON mode). Only this button can spend the stored DeepSeek key. `all`, ordinary refreshes and public requests never invoke a model.
- **Scheduled:** Hermes runs `deploy/anden_sol.py` daily at **05:00, 11:00 and 16:30 Europe/Madrid**, including DST. The script explicitly requests `gpt-6.2-sol` with **medium** reasoning through the `openai-codex` subscription, not the DeepSeek key. It checks the provider and model before returning results. There is no model fallback on failure.

Both paths refresh Metro and Renfe, check freshness, collect supplemental notices and use the same validation, date checks, station mapping, six-language summaries and atomic snapshot. Only public notices and station catalogues go to the model (up to 10 records per batch and 60 per run), never device keys, locations or usage data. Concurrent analyses cannot overwrite each other. A provider failure or stale primary feed preserves the last good analysis. Optional source failures are flagged separately.

Primary feeds: Metro line status and station markup, Renfe GTFS-RT. Supplemental sources: CRTM Metro, Cercanías and Metro Ligero boards, Renfe Madrid notices, Metro works. Equivalent supplemental segments or closures with overlapping dates attach to the exact primary revision as additional sources, not an override. Check the original texts for disagreements, especially when works dates differ.

The signed admin dialog compares successful runs: new, edited (before/after), removed. **Все текущие** includes unchanged announcements, divided into active and scheduled, sorted by start for upcoming work. Missing does not necessarily mean resolved. The latest validated schedule is saved atomically in `$ANDEN_STATE/analysis.json`. `$ANDEN_STATE/analysis-history.jsonl` is private (0600), append-only: each analysis records time, model, sources and full diff before replacing the snapshot, including empty diffs; errors are separate entries. Keep both files outside the web root and include the journal in backups and log rotation.

**Public visibility:** a confirmed interval is `[start, end)` in Madrid time. The public board may preview a confirmed change up to 30 minutes before its start. The private push dispatcher reads the validated schedule, not this public preview. Expired entries are excluded on read. New successful analyses replace the schedule, removing withdrawn entries. Matching the operator revision by content fingerprint prevents an old summary from overriding a changed or withdrawn primary notice. Supplemental notices have a 24-hour freshness limit measured from the later of analysis and effective start, bounded by the stated end. A failed optional source is not treated as a withdrawal. Unverified timing is not a forecast; consult the original operator text.

Public requests and the admin list read only the last successful LLM snapshot. No visitor request, background source poll or “Обновить всё” refreshes incident sources. The app periodically rereads the saved result and can recheck at an activation boundary via `refreshInMs`; these reads never contact operators or invoke a model. After 24 hours without a successful analysis the snapshot is marked stale. Test with `python3 -m unittest test_analysis test_analysis_http test_control` and `python3 test_device_browser.py` using isolated fixtures.

## Favorites and optional closure notifications

The star beside the station picker opens **Favorites** on both Metro and Cercanías. Add the current station, open another saved board, remove a station or toggle its alerts. **Lines** is a separate, derived list: all lines of all saved stations appear there. A shared line appears once; it disappears when the last station serving it is removed. Mute individual lines independently of station alerts. A line alert can be about a **different part** of that line; it does not mean your station is closed.

- Automatic favorites are learned **on this device**: four deliberate station selections, at least an hour apart within seven days, each followed by ten uninterrupted seconds with that board visible. No scroll or additional tap is required. Restores, automatic refresh, opening a notification, and a background or covered board do not qualify. Four separate visits can qualify on one day.
- A station with **four or more distinct line families in its own network** is manual-only. Metro Atocha (L1) can qualify; Atocha Cercanías cannot. Either can always be saved manually. Branches such as C4a/C4b count once for this threshold, but have separate alert switches. A whole-family bulletin applies to the relevant branches.
- Removing a station prevents future automatic re-adds, even after four further visits. A deliberate manual re-add clears that exclusion. Saved choices, muted lines and exclusions live in this browser profile; clearing site data resets them.
- No push permission prompt at startup or on auto-add. Tap **Activate push notifications** in Favorites to subscribe on this device. Enabled station and line switches include future automatic favorites while subscribed. Denied permission must be changed in browser settings; on iOS/iPadOS use the installed Home Screen web app. Favorites still work without push or server configuration.
- Sends only validated **station closures and rail service suspensions**. A confirmed upcoming closure notifies on its start date at 08:00 Europe/Madrid, or at its start if earlier. An unexpected closure notifies once it appears in a fresh validated snapshot. This is **not a live incident feed**: detections depend on the existing analysis runs. Do not expect instant delivery from the operator, or new pushes for expired/withdrawn/stale entries. Multiple matching favorites do not produce separate notifications for one event; changes of scope or time can produce an update.

### Operator: enable Web Push (optional)

Favorites work without credentials. To enable background delivery, use the existing private `ANDEN_STATE` volume (0700, writable only by the API user), configure the exact HTTPS `ANDEN_ORIGIN`, then provide:

1. `push-vapid.pem`: a **dedicated** P-256 VAPID private key in PEM format, e.g. run `(umask 077; openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out push-vapid.pem)` from the state directory as the service operator. Create it only if absent; **do not overwrite an existing key**. Do not reuse the admin device's signing key.
2. `push-subject.txt`: the operator's contact, e.g. `mailto:ops@example.org` (replace the example). Restrict both files to the API service account (0600).
3. Restart the API. `GET /api/push/config` reports whether push is enabled and returns **only the public key**. Without these files it returns disabled. No Compose changes, new operator polling, extra LLM calls, host cron, user accounts or incoming provider callbacks are needed.

The API's dispatch loop reads the existing validated incident snapshots. The private `push.sqlite3` holds subscription endpoints and keys, an ownership-token hash, language, enabled station/line IDs and delivery state. It does **not** receive the favorites view history, exclusions or location. Endpoints are bearer secrets: protect the state directory and backups; never log or publish them. Unsubscribing removes the subscription; expired provider subscriptions are pruned on delivery. Back up the private VAPID key securely; rotating it requires device subscriptions to be renewed.

## What it does

- **Tap a train card** for the full scrollable stop list. Metro uses published line order (Metro de Madrid line pages in `data/stations.json`, `public/metro-lines.mjs`), not a live train itinerary. Circular lines show one circuit. Drupal directions such as `Lucero - Andén 1` supply a separate platform. When the destination is missing, Metro shows a static diagram anchored at the selected station, oriented away from a terminus or showing both sides at intermediate stops. On a first-load forecast failure, available diagrams remain navigable without invented trains or times. Cercanías uses the first departure’s matched scheduled GTFS run, including through services with the same block and identical handover stop, sequence and time. Only show stops up to the operator’s announced destination. Unmatched trips show no invented stops. The highlighted station is the selected station, not the train’s live position.

- **Tap a station in the route to switch.** An unclosed stop asks for confirmation (station name, line badges, cancel / open board); confirming selects that station and closes the route. Closed stops skip the confirmation: clicking the stop opens the closure notice with a direct “open board” button under it. Incident icons and route markers still open the notice itself. When a closure includes a replacement bus, the route shows a blue bus badge at the start of the affected segment, with the service number when the source text provides one (e.g. `SE723`, or the officially confirmed `S10` for the L10 Bernabéu works), and a separate blue branch curving around the interrupted rail segment. Clicking the badge opens the notice with the bus details.

- **Two networks, one interface.** Separate Metro and Cercanías pages, each with its own station and saved board.
- **Find your station.** Accent-insensitive name and line search across bundled catalogues of 276 Metro and 95 Cercanías stations. Use the location button to select the nearest station; coordinates are processed in the browser, not sent to the backend.
- **Choose the lines you need.** When all lines are selected, tapping a line isolates it. Add or remove other lines with further taps; **×** restores all lines. Preferences are saved per station and network.
- **Every direction has its next train.** Metro shows all available forecasts without a time cap. Cercanías groups by line and destination, keeping its nearest train regardless of waiting time; the following train is shown only within 30 minutes. Tracks belong to each departure rather than creating duplicate direction cards.
- **Fewer probable branch duplicates.** In Cercanías, a timetable-only row is hidden if a future live departure on another branch of the same line family has the same destination and an absolute time difference of at most five minutes. This heuristic runs after line selection and before grouping; it does not remove source data, merge live trains, or affect Metro.
- **Compact boards at major stations.** Cercanías initially shows the six directions with the nearest departures. A “More N directions” button reveals the rest, with a summary of the nearest hidden departure. Line filters reset this expansion. Timetable-only departures remain available and explicitly marked, never removed just for lacking real-time data.
- **Automatic updates.** Visible, online tabs poll roughly every 15 seconds with a per-tab timing offset. The backend caches each station on demand for 12 seconds and coalesces concurrent requests. If refresh fails, it can return a cached board younger than two minutes, explicitly marked stale and with its original timestamps. Manual refresh is available too.
- **Honest freshness.** Tap a card to see when its forecast was formed. Timetable-only departures are explicitly marked; fetching old source data does not turn it into a new prediction.
- **Installable and offline-capable.** Add the PWA to your home screen. Without connectivity, the last saved board is clearly identified as a snapshot, never LIVE.
- **Share the app.** The Share button opens the device’s share sheet where supported, otherwise copies the current network’s link. If clipboard access is blocked, it shows a selectable link. Shared links exclude query parameters and local preferences.
- **Six languages.** Spanish, English, French, Ukrainian, Russian, and Mandarin Chinese (Simplified), with automatic language selection and a persistent manual override.
- **No account or third-party analytics.** Preferences and snapshots live in your browser. The app does not require user API keys. The hosted instance keeps private, five-minute sliding usage sessions with IP, User-Agent, first/last request times, UI language and selected station; these are not published in the repository.

## Run locally

Requires **Python 3.11+**. Node.js is only needed for development tests; there is no frontend build step.

```sh
git clone https://github.com/air17/anden.git
cd anden
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py --host 127.0.0.1 --port 8787
```

Open **http://localhost:8787** for Metro or **http://localhost:8787/renfe/** for Cercanías. The backend needs outbound HTTPS access to the transport operators. No database or API-key configuration is required.

Geolocation and service workers require a secure context: localhost works for development; use HTTPS for access from another device and PWA installation.

Location is requested only after pressing the location button. The first request favours speed (`enableHighAccuracy: false`, 4-second timeout) and accepts cached coordinates up to **30 seconds** old. If the reported accuracy cannot clearly distinguish the nearest station from the runner-up, a fresh high-accuracy request follows (15-second timeout). If that result is still ambiguous, the station is left unchanged and the user is asked to choose manually. An already saved station catalogue can be used without waiting for its network refresh. Browser accuracy is an estimate, so this is not a guarantee of the user's exact position.

## Architecture

```text
Browser / installed PWA
  ├─ /             Metro
  ├─ /renfe/       Cercanías
  └─ shared vanilla JavaScript, CSS, localStorage and service worker
          │ JSON requests every ~15 s while visible and online
          ▼
Caddy (static files and TLS) → aiohttp (API only)
  ├─ independent on-demand station caches, 12 s TTL
  ├─ request coalescing and bounded upstream concurrency
  ├─ Metro website EN → ES → legacy XML → CRTM → OK Transporte
  └─ Cercanías official station departure board
```

### Project layout

```text
server.py                 Entry point, station catalogues and Metro website parser
async_api.py              Async HTTP API, station caches and admission limits
app_provider.py           Metro app XML provider
renfe_provider.py         Cercanías station-board provider
public/                   PWA shells, shared UI, translations and assets
public/board-filters.mjs   Line selection, following-train horizon and compact direction paging
data/                     Bundled station catalogues and coordinates
deploy/                   Caddy and hardened systemd examples
test_*.py                 Python unit tests
test_*.mjs                JavaScript unit tests
tests/                    Playwright browser tests
docs/screenshots/         Product screenshots
```

### HTTP API

```text
GET /api/stations
GET /api/arrivals?station=410
GET /api/renfe/stations
GET /api/renfe/arrivals?station=35702
GET /api/incidents?network=metro
GET /api/incidents?network=renfe
```

`410` is the Metro website ID for Almendrales; `35702` is the Renfe ID for Doce de Octubre. Operator IDs are not interchangeable. The frontend defaults to these two stations.

Arrival responses preserve the station, source timestamps, fetch timestamp, line, destination, and platform where available. Cercanías additionally preserves absolute departure times and whether each train has a real-time prediction. The API can return a wider horizon than the filtered UI.

## Data sources and accuracy

This is an **independent project**, not an official Metro de Madrid or Renfe application.

### Metro

The first successful board wins. For Almendrales the request order is:

1. `https://www.metromadrid.es/en/metro_next_trains/modal/410`
2. `https://www.metromadrid.es/es/metro_next_trains/modal/410`
3. `https://serviciosapp.metromadrid.es/servicios/rest/teleindicadores/351` (legacy XML)
4. `https://www.crtm.es/widgets/api/GetStopsTimes.php?codStop=4_267&type=1&orderBy=2&stopTimesByIti=3`
5. `https://api-u.oktransit.app/v1/stops/madrid/4-267/arrivals`

The IDs differ by provider. `data/crtm-stops.json` maps Metro GIS codes to CRTM stop codes using the nearest station in the CRTM M4_Red/M10_Red layers, preferring Metro at mixed interchanges. Empty JSON forecasts fall through. The site and XML can return valid direction records without estimates; these do not trigger extra requests. No platform is inferred.

For forecasts older than 90 seconds, the UI subtracts full elapsed minutes from the original source estimate. Negative results are treated as unavailable, and a valid following train can move into the primary slot. This is a calculated countdown, not a new source prediction. **“Arriving” does not confirm that a train's doors are open.**

### Cercanías

The backend reads the official station departure board, for example:

```text
https://tiempo-real.renfe.com/renfe-json-cutter/write/salidas/estacion/35702.json
```

When the operator request fails or a nonempty feed is over five minutes old, the backup uses the Madrid GTFS calendar and stop times (`renfe_directions.py`) plus shared Renfe `trip_updates.json` and `vehicle_positions.json` snapshots. A valid empty operator board never triggers timetable fallback. A fresh GTFS-RT vehicle entering or stopped at the exact station can still be displayed as a position-only row, without a guessed departure or platform.

On normal boards, Renfe forecasts win. Optional GTFS-RT supplements timetable-only rows and shows progress along the ordered route. Positions expire after 60 seconds; matching requires a unique stop and trip on the appropriate service day. Positions are computed solely from vehicle latitude/longitude and GTFS stop and shape geometry. Ignore vehicle stopId and currentStatus. Within 120 m a station is considered occupied (proximity, not a confirmed stop); otherwise project onto the trip shape, reject points over 250 m off track and estimate approach within the last 450 m. Fractional progress places the icon between station centres. Position-only rows require a boardable stop and a fresh coordinate-derived station/approach match. Do not remove a late train just because a trip update now targets the next station and the old scheduled departure has passed. Early origin assignments are hidden. The refresh is shared and asynchronous; a missing index or feed must not suppress the primary board. The next refresh always tries the operator again.

The backup shows a two-hour window. A direct update to the selected stop’s **departure** is `realtime`; a delay carried from the same train at an earlier stop, or inferred from arrival versus scheduled arrival, is `estimated`. With no usable update, `schedule` is timetable only. GPS indicates activity, never a departure time or a track. A predicted departure is not proof of actual departure. The fallback needs a current timetable index; rebuild it before deploying a schema change.

At a cross-line handover (e.g. C2/C8 at Chamartín), GTFS may split one train into two trip IDs. Keep both line entries only for a unique matching service, block, stop, sequence and scheduled departure with pickup on the outgoing leg. The incoming line uses the next segment’s destination. Its estimated handover time excludes station dwell; the outgoing line keeps its own departure. Neither GPS nor a matching minute alone establishes a connection. No operator board is used to calculate the backup.

Countdowns use absolute departure timestamps. A revised departure time is a prediction, not proof that the train has departed. Trains without real-time information are marked as timetable-only. LIVE requires a fresh successful fetch and a source board no older than five minutes.

### Limitations and attribution

- These are publicly reachable operator endpoints, not a documented, versioned API contract with a guaranteed SLA. Availability, coverage, formats, and forecasts may change.
- A successful request can still contain stale data. A saved offline board is not evidence that a train is currently running.
- Times are calculated in `Europe/Madrid`, independent of the device timezone.
- Bundled catalogues may lag network changes. Some stations or directions may have no forecast.
- Metro de Madrid and Cercanías/Renfe logos, names, colours, and source data belong to their respective owners. Their presence identifies the data source and does not imply affiliation or grant rights to those assets.
- Public access to an endpoint does not by itself establish an open-data licence. Check the operator's terms before redistributing source data or running a high-volume service.

## Tests

Python and JavaScript unit tests:

```sh
python3 -m unittest discover -v -p 'test_*.py'
node --test test_*.mjs
```

[GitHub Actions](https://github.com/air17/anden/actions) runs these checks and the Chromium fixture suite on pull requests using standard GitHub-hosted Linux runners. Pushing a feature branch does not start a second run. The separate production workflow reuses the same checks to verify the actual main revision before release. No production secrets or operator availability are required for the Chromium check:

```sh
python3 -m pip install -r requirements.txt
npm ci
npx playwright install chromium
npx playwright test --config playwright.fixtures.cjs
```

The fixture suite serves both real pages on loopback and passes small Metro Drupal and Renfe station-board responses through the production parsers. The samples reuse the operator field names and labels in `test_server.py` and `test_renfe.py`; they are reduced reconstructions, not raw captures. Entering/missing forecasts, timetable-only rows, empty/stale data, and simulated outages are controlled variants. No fixture is evidence of current service. The broader browser commands below remain opt-in.

Browser tests require Node.js with the built-in test runner (Node 20+ recommended):

```sh
npm ci
npx playwright install chromium
# Start the Python server in another terminal, then:
APP_URL=http://localhost:8787 npx playwright test tests --workers=2
```

The suite covers both networks, line solo/add/reset behaviour, translated empty states, forecast aging, timetable filtering, keyboard interaction, geolocation, polling, error classification, and offline reload. Most edge cases use explicit fixtures and a controlled clock; some smoke tests exercise real upstream data, so operator outages can affect those tests.

## Deployment

Example configuration lives in [`deploy/`](deploy/):

- `anden.service` runs the backend on loopback with a dynamic service user, filesystem restrictions, and resource limits.
- `Caddyfile` terminates HTTPS, serves `public/` directly, and proxies only `/api` and `/api/*` to the loopback backend. It allows same-origin geolocation.

Adapt the domain, install paths, virtual environment, and port to your host. Serve **both** the Python API and static assets; GitHub Pages alone cannot run this backend. The API limits bursts per client IP and caps outstanding work; overload returns `429` or `503` with `Retry-After`. Usage events go through a bounded in-memory queue into batched SQLite transactions. Run `python bench_async_api.py` to exercise local HTTP and SQLite with simulated operator latency and no real operator calls.

The production instance uses a separate runtime directory. Pushes to main deploy after passing CI (see Production deployment below). The trusted host publisher generates content-addressed JS, CSS and images (including transitive imports), a deduplicated SW precache and automatic cache version. Install `brotli` on the host; Caddy serves precompressed variants and caches fingerprinted assets for one year. HTML, manifest and SW revalidate. Original paths remain for compatibility. Changes only under `public/` reuse the running backend when the rest of the deployed Git tree matches; manual dispatch forces a rebuild. The API image’s standalone static copy is not the production web root.

### Docker backend

Build from the checkout root and run the same Python entry point as the systemd service:

```sh
docker build -t anden-backend .
docker run --rm --name anden -p 127.0.0.1:8788:8788 anden-backend
```

Open http://localhost:8788/. The image serves the API, bundled station catalogues and the public UI. It runs as UID/GID 10001:10001. Its health check reads only the local HTTP shell, **not** provider availability. No external services, tokens or database server are needed to start; live arrival requests nevertheless need operator network access. The CI test image is not pushed to a registry; production builds locally.

Optional persistent usage statistics: add `-v anden-state:/var/lib/anden -e ANDEN_USAGE_DB=/var/lib/anden/usage.sqlite3` before the image name. For a bind mount, pre-create the directory with owner 10001:10001 and mode 0700. Keep it outside the checkout and never serve it. Private controls are off by default; enabling them additionally requires `ANDEN_STATE=/var/lib/anden` and `ANDEN_ORIGIN` set to the exact external HTTPS origin. The standalone API does not run maintenance. Production Compose starts a separate worker from the same image.

Use a reverse proxy for public HTTPS. The app trusts the forwarded client-IP header only from a loopback peer; with Docker bridge networking the backend may see the bridge gateway and group requests under a shared client rate limit. Do not expose the container port publicly or trust arbitrary forwarded headers. Existing systemd deployment files are unchanged.

To repeat the CI image test locally: `bash tests/container-smoke.sh anden-backend`. It runs with networking isolated, uses a disposable named volume, and removes it afterwards.

### Production deployment (maintainer)

Actions → Deploy production → Run workflow → main, as the repository owner. Pushes to main also deploy automatically. The optional ANDEN_DEPLOY_TRIGGER Actions secret can only wake the watcher via forced-command SSH; a 150-second timer is the fallback. The host verifies public Actions metadata: only a main push or owner dispatch with all three test jobs green and the SHA still at main is eligible. No interactive server access, Actions write permission or self-hosted runner is needed. The server builds locally, switches the static tree and API together, and restores the previous release on failed startup or smoke checks. The workflow waits for the exact revision, run and attempt at `/release.txt`. For failure diagnostics see `journalctl -u anden-deploy -u anden`. Redeploy a reverted main to roll back manually. Data migrations need separate planning; code rollback does not revert SQLite.

Production uses the versioned `compose.yaml` with Docker Compose v2 and BuildKit. The API binds loopback on the host network, UID 10001, while the maintenance worker (UID 985) can write the two caches but cannot read API state. Both use a read-only root, no capabilities, bounded logs and resource limits. `maintenance.py` handles GTFS at 07:15 and 15:15 and catalogues Mondays at 04:15 Madrid, including missed slots and signed admin requests. Codex remains on the host. A release keeps the previous version and one additional release for rollback. Cleanup only targets Andén release tags, never global Docker data.

Host bootstrap (not auto-updated): install `deploy/docker/anden.service` with `deploy/anden-scheduler.conf` as a drop-in; install the deploy units, `publish.py`, executable `ready` and the approved `compose.yaml` policy under `/usr/local/lib/anden/` (units in `/etc/systemd/system`). Host Python needs PyYAML. Prepare `/var/lib/private/anden` (10001:10001, 0700), `/var/lib/anden-requests` (10001:985, 0750) and `/var/cache/anden-{catalogues,gtfs}` (985:985, 0755). Bootstrap `/srv/anden/current` with `public/`, `compose.yaml`, `maintenance.enabled` and `image.env` containing IMAGE set to the built tag. Caddy serves `/srv/anden/current/public`. Enable anden.service and anden-deploy.path/timer only; disable legacy maintenance timers and paths. Host policy allows bounded resource changes automatically, but new mounts, commands or privileges require host approval. Never mount docker.sock into the app.

### Route restrictions

Manual DeepSeek and scheduled Codex processing share the same category instructions and validation. Delay-only reports are omitted; live arrivals remain authoritative. The diagram distinguishes suspended service, fully closed stations, unavailable transfers, transfers without a street exit, non-stop trains, lifts, escalators and other access restrictions. A verified platform change shows the old number struck through beside the new number. A short turn dims the remaining route only when the original direction and new terminus are identifiable on an unambiguous path. These annotations do not modify operator forecasts.

### Special service hours

Dated special opening/closing times from official notices, including Metro press releases linked from its home page, can be shown as a separate chip above the board on the affected service day. A notice can cover the network, selected lines, a station, or specific lines at that station. Hiding all affected lines hides a line-specific chip. Tap for the original notice. Times are not guessed from a missing train. The board rereads the saved result at the next known start time or within ten minutes.

### Optional Hermes scheduler (Linux)

Deploy `scheduled_analysis.py` beside `server.py`. Install `deploy/anden-scheduler.conf` as an `anden.service` drop-in, setting `ANDEN_SCHEDULER_UID` to the **trusted Hermes account UID** on this host. Reload systemd and restart Andén. Without that setting the scheduler listener is disabled. Communication uses an abstract Unix socket, checking the UID on the server and API container host PID and UID on the client. No network endpoint, browser invitation or Codex token is required by Andén.

Copy `deploy/anden_sol.py` into the Hermes profile’s `scripts/` directory, ensure the Hermes Python runtime can import `agent.auxiliary_client`, and configure Codex OAuth in that profile. Register two script-only Hermes cron jobs (`no_agent=true`, `0 5,11 * * *` and `30 16 * * *`, timezone `Europe/Madrid`); the script itself calls the model. Running the script with `--check` performs a **real** update and prints the result. Verify the saved `model`, `updatedAt` and journal before enabling routine operation.

### Optional Cercanías direction index

`renfe_directions.py` streams Renfe’s static GTFS independently of the live board. Match trip, route, line, station and scheduled Madrid service time. Blue/left and orange/right distinguish opposite runs, not walking directions. At Atocha, Recoletos, Sol and Embajadores are blue; Entrevías, Villaverde Bajo and Méndez Álvaro are orange. A missing match leaves a neutral track badge. `nextStop` is scheduled, not a live prediction. The board remains usable without the index.

For local testing set `ANDEN_GTFS_INDEX` to an absolute writable database path, run `python renfe_directions.py`, then start the server with the same environment. Production maintenance rebuilds `/var/cache/anden-gtfs/legs.db` by atomic replacement. Keep this generated file outside Git and the web root.

### Private usage sessions

The backend stores private usage records in SQLite, enabled with `ANDEN_USAGE_DB=/var/lib/anden/usage.sqlite3`. The host provisions this directory with mode `0700`; the database is `0600`, outside the public web root. Local development does not store usage unless this environment variable is set.

A device is approximated by **IP + User-Agent**, not fingerprinting or a cookie. If its next request arrives less than **300 seconds after its previous request**, the same row is updated: `last_seen`, request count, and the most recently reported UI language, language mode (`auto` / `manual`), network and selected station. `first_seen` is unchanged. The window slides on every request; a gap of five minutes or more starts a new row. Only `GET` requests to the four station/arrival API endpoints with valid app UI-language and language-mode headers create or extend sessions. HTML pages, static assets, unknown API endpoints, HEAD probes, and requests without the app metadata are ignored, including for `last_seen`. These headers distinguish ordinary application traffic from generic crawlers, but can be imitated and are not authentication. Timestamps are Unix seconds in UTC.

The language is the actual displayed UI language, including the resolved language when Auto is selected, not merely the browser's Accept-Language. Station names come from the server's catalogue and reflect the selected board, not unfinished search text. Language changes are recorded on the next API request, including the automatic poll. Caddy overwrites `X-Anden-Client-IP` with its TCP peer address; the backend accepts it only from a loopback proxy. If a trusted CDN is added, configure that explicitly first.

There is no separate per-request access log, no import of the previous log format, and no backwards-compatibility schema. Never commit the database or expose it over HTTP. Shared IPs and identical User-Agents can merge devices; network changes can split one device into multiple records. Bots and automatic refreshes are included; fully offline activity cannot be recorded.

## Contributing

Bug reports should include the network, station, selected lines, approximate time, UI language, and what you expected to see. Screenshots help, but avoid sharing precise location or private browser data. For code changes, preserve the distinction between source predictions, timetable data, calculated countdowns, and offline snapshots; run the relevant unit and browser tests before opening a pull request.