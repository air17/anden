# Operator handbook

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

The small star beside the current station’s line badges adds or removes that station (filled when saved). The neutral star-and-list button in the header opens **Favorites** on both Metro and Cercanías: the **Stations** tab opens saved boards and lets you remove them; **Alerts and lines** holds notification settings and separate station and line switches. **Lines** is a derived list: all lines of all saved stations appear there. A shared line appears once; it disappears when the last station serving it is removed. Mute individual lines independently of station alerts. A line alert can be about a **different part** of that line; it does not mean your station is closed.

- Automatic favorites are learned **on this device**: four deliberate station selections, at least an hour apart within seven days, each followed by ten uninterrupted seconds with that board visible. No scroll or additional tap is required. Restores, automatic refresh, opening a notification, and a background or covered board do not qualify. Four separate visits can qualify on one day.
- A station with **four or more distinct line families in its own network** is manual-only. Metro Atocha (L1) can qualify; Atocha Cercanías cannot. Either can always be saved manually. Branches such as C4a/C4b count once for this threshold, but have separate alert switches. A whole-family bulletin applies to the relevant branches.
- Removing a station prevents future automatic re-adds, even after four further visits. A deliberate manual re-add clears that exclusion. Saved choices, muted lines and exclusions live in this browser profile; clearing site data resets them.
- No push permission prompt at startup or on auto-add. Tap **Activate push notifications** under Favorites → Alerts and lines to subscribe on this device. Enabled station and line switches include future automatic favorites while subscribed. Denied permission must be changed in browser settings; on iOS/iPadOS use the installed Home Screen web app. Favorites still work without push or server configuration.
- Sends only validated **station closures and rail service suspensions**. A confirmed upcoming closure notifies on its start date at 08:00 Europe/Madrid, or at its start if earlier. An unexpected closure notifies once it appears in a fresh validated snapshot. This is **not a live incident feed**: detections depend on the existing analysis runs. Do not expect instant delivery from the operator, or new pushes for expired/withdrawn/stale entries. Multiple matching favorites do not produce separate notifications for one event; changes of scope or time can produce an update.

### Operator: enable Web Push (optional)

Favorites work without credentials. To enable background delivery, use the existing private `ANDEN_STATE` volume (0700, writable only by the API user), configure the exact HTTPS `ANDEN_ORIGIN`, then provide:

1. `push-vapid.pem`: a **dedicated** P-256 VAPID private key in PEM format, e.g. run `(umask 077; openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out push-vapid.pem)` from the state directory as the service operator. Create it only if absent; **do not overwrite an existing key**. Do not reuse the admin device's signing key.
2. `push-subject.txt`: the operator's contact, e.g. `mailto:ops@example.org` (replace the example). Restrict both files to the API service account (0600).
3. Restart the API. `GET /api/push/config` reports whether push is enabled and returns **only the public key**. Without these files it returns disabled. No Compose changes, new operator polling, extra LLM calls, host cron, user accounts or incoming provider callbacks are needed.

The API's dispatch loop reads the existing validated incident snapshots. The private `push.sqlite3` holds subscription endpoints and keys, an ownership-token hash, language, enabled station/line IDs and delivery state. It does **not** receive the favorites view history, exclusions or location. Endpoints are bearer secrets: protect the state directory and backups; never log or publish them. Unsubscribing removes the subscription; expired provider subscriptions are pruned on delivery. Back up the private VAPID key securely; rotating it requires device subscriptions to be renewed.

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
