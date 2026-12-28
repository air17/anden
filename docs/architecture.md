# Architecture and data sources

The optional Compose Caddy compresses and proxies the frontend from the same tested API image, which includes fingerprinted assets. The reference host instead serves a separate precompressed public tree with its own Caddy. Maintenance publishes validated catalogues and a GTFS index into dedicated shared caches; the API serves the bundled catalogues if these are missing.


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


## What it does

- **Tap a train card** for the full scrollable stop list. Metro uses published line order (Metro de Madrid line pages in `data/stations.json`, `public/metro-lines.mjs`), not a live train itinerary. Circular lines show one circuit. Drupal directions such as `Lucero - Andén 1` supply a separate platform. When the destination is missing, Metro shows a static diagram anchored at the selected station, oriented away from a terminus or showing both sides at intermediate stops. On a first-load forecast failure, available diagrams remain navigable without invented trains or times. Cercanías uses the first departure’s matched scheduled GTFS run, including through services with the same block and identical handover stop, sequence and time. Only show stops up to the operator’s announced destination. Unmatched trips show no invented stops. The highlighted station is the selected station, not the train’s live position.

- **Tap a station in the route to switch.** An unclosed stop asks for confirmation (station name, line badges, cancel / open board); confirming selects that station and closes the route. Closed stops skip the confirmation: clicking the stop opens the closure notice with a direct “open board” button under it. Incident icons and route markers still open the notice itself. When a closure includes a replacement bus, the route shows a blue bus badge at the start of the affected segment, with the service number when the source text provides one (e.g. `SE723`, or the officially confirmed `S10` for the L10 Bernabéu works), and a separate blue branch curving around the interrupted rail segment. Clicking the badge opens the notice with the bus details.

- **Two networks, one interface.** Separate Metro and Cercanías pages, each with its own station and saved board.
- **Find your station.** Accent-insensitive name and line search across bundled catalogues of 276 Metro and 95 Cercanías stations. Use the location button to select the nearest station; coordinates are processed in the browser, not sent to the backend.
- **Choose the lines you need.** When all lines are selected, tapping a line isolates it. Add or remove other lines with further taps; **×** restores all lines. Preferences are saved per station and network.
- **Every direction has its next train.** Metro shows all available forecasts without a time cap. Cercanías groups by line and destination, keeping its nearest train regardless of waiting time; the following train is shown only within 30 minutes. Tracks belong to each departure rather than creating duplicate direction cards.
- **Fewer probable branch duplicates.** In Cercanías, a timetable-only row is hidden if a future live departure on another branch of the same line family has the same destination and an absolute time difference of at most five minutes. This heuristic runs after line selection and before grouping; it does not remove source data, merge live trains, or affect Metro.
- **Compact boards at major stations.** Cercanías initially shows the six directions with the nearest departures. A “More N directions” button reveals the rest, with a summary of the nearest hidden departure. Line filters reset this expansion. Timetable-only departures remain available and explicitly marked, never removed just for lacking real-time data.
- **Automatic updates.** Visible, online tabs poll roughly every 15 seconds with a per-tab timing offset. The backend caches each successful Metro, Cercanías, and Bus board on demand for 10 seconds by default (signed admin setting, 5–120 seconds) and coalesces concurrent requests. If refresh fails, it can return a cached board younger than two minutes, explicitly marked stale and with its original timestamps. Manual refresh is available too.
- **Honest freshness.** Tap a card to see when its forecast was formed. Timetable-only departures are explicitly marked; fetching old source data does not turn it into a new prediction.
- **Installable and offline-capable.** Add the PWA to your home screen. Without connectivity, the last saved board is clearly identified as a snapshot, never LIVE.
- **Share the app.** The Share button opens the device’s share sheet where supported, otherwise copies the current network’s link. If clipboard access is blocked, it shows a selectable link. Shared links exclude query parameters and local preferences.
- **Six languages.** Spanish, English, French, Ukrainian, Russian, and Mandarin Chinese (Simplified), with automatic language selection and a persistent manual override.
- **No account or third-party analytics.** Preferences and snapshots live in your browser. The app does not require user API keys. The hosted instance keeps private, five-minute sliding usage sessions with IP, User-Agent, first/last request times, UI language and selected station; these are not published in the repository.


### EMT buses (blue)

Priority for each requested printed EMT stop number: official MobilityLabs EMT (when configured and successful), then the unofficial publicly reachable OKTransit endpoint, then CRTM (unconfirmed). E.g. AV. CÓRDOBA Nº 19 is GIS ID `6_785` but printed EMT stop number **5703**, and OKTransit expects `https://api-u.oktransit.app/v1/stops/madrid/6-5703/arrivals`. Never use the GIS ID for ETA lookups. The OKTransit response must have a fresh currentTime, transport mode 6, matching catalogue line evidence and explicitly real-time predictions. Cancelled, timetable-only and earliest-bound rows are never represented as exact ETAs; if no precise live forecast remains, fall back immediately to CRTM. Source is labelled OKTransit, not official EMT; public reachability does not imply a documented SLA or licence. Requests are on-demand, coalesced, cached and rate-limited with Retry-After/cooldown; failure falls back to CRTM. Regional green buses remain unchanged.
