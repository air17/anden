# Troubleshooting

| Symptom | Check |
| --- | --- |
| Cannot open the local board | Run `make doctor`, `docker compose ps`, then `docker compose logs --tail=80 api maintenance`. Use localhost, port 8788 (8789 for dev). |
| GHCR unauthorized or manifest missing | First-publication/visibility and platform matter. Use the source-build fallback in [installation](installation.md); do not enter credentials for a public package. |
| Stations work but some directions or arrivals are missing | The bundled catalogue is ready before downloads; check maintenance logs, operator connectivity and /var/cache/anden-gtfs/legs.db. Offline/stale results do not prove a live operator outage. |
| Secure controls/push not available | Use exact ANDEN_ORIGIN and localhost or HTTPS. Ask the local operator for a new private enrollment link. Push additionally needs VAPID configuration and a supported browser. |
| Caddy has no certificate | Check DNS (including IPv6), firewall, NAT, port ownership and the Caddy logs. Do not repeatedly wipe Caddy's volume. |
| Development shows old content | Check you opened localhost:8789, disable SW in this dev profile, hard reload. Fixtures are deliberate, not operator predictions. |
| Restore refused | Stop the intended target API; choose a fresh project or empty volume. Never solve this with a blanket volume prune. |
| Reference deployment refuses Compose or has no receipt | Follow [the explicit operator migration](deployment.md); do not broaden the host policy. |
