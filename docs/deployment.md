# Deployment

## Your own server

Install Docker on the target Linux host, clone the repo and run `make deploy` **on that host**. Nothing in this command connects to the reference production server. The production overlay uses the same named storage with restart/resource limits. Make defaults to the production overlay for follow-up commands, so `make update`, `make doctor`, `make logs`, `make backup` and `make down` select the same project. Set `COMPOSE_PROFILES=https` in .env to keep Caddy enabled across operations. An update pulls the configured image and recreates the containers without resetting volumes. To roll back, retain the previous image digest in .env and run `make MODE=prod up`; application rollback does not undo a database migration. Back up first.

- **Existing reverse proxy:** keep your host Caddy/nginx; proxy to 127.0.0.1:8788, set ANDEN_ORIGIN to your exact public HTTPS origin. Nothing binds 80/443 by default.
- **Optional Compose Caddy:** copy .env.example to .env, set DOMAIN to your DNS hostname; point A and any AAAA records here, allow TCP 80/443, ensure no other service owns those ports. Then `docker compose --profile https up -d` or `COMPOSE_PROFILES=https make deploy`. Keep that profile active when updating. Caddy handles certificate issuance/renewal, compression and cache headers; the backend image includes the fingerprinted dependency graph. Its /data volume stores ACME state. Caddy overwrites the client IP header and forwards via a dedicated Unix socket. The API trusts this socket and its existing loopback proxy path, not headers from other Docker peers. [Caddy HTTPS requirements](https://caddyserver.com/docs/automatic-https).
- **Images:** this repo runs tests on PRs **without publishing**. On a successful main run it promotes the very same tested Linux/amd64 image, without rebuilding, to `ghcr.io/air17/anden:latest` and `ghcr.io/air17/anden:sha-<7 hex>`. A real `v1.0.0` tag runs CI and publishes `:1.0.0` without moving latest or deploying the tag. No release tag is created by this change. Avoid reusing version tags. The first GitHub Packages version can be private even for a public repo: the owner must set package visibility to public for anonymous pulls and confirm with a clean Docker config. [GHCR visibility and authentication](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry).

## Existing air17 reference host: required operator migration before merge

The old trusted publisher loads root compose.yaml from each fetched checkout and compares it with a root-owned policy. The new root file is portable, so the old publisher will (correctly) refuse it. **Do not approve the portable Compose as the host policy.** No CI job may write or install the trusted publisher.

1. From a separate reviewed PR checkout, confirm the shipped reference policy equals the installed one: `sudo cmp deploy/docker/host.compose.yaml /usr/local/lib/anden/compose.yaml`. If different, stop and reconcile manually. Review the watcher diff, ensure no deployment is in progress, and record `readlink -f /srv/anden/current` as the known-good release. Existing data paths, permissions, Caddy, systemd units and environment drop-ins are unchanged.
2. Stage the reviewed watcher locally on the host: `sudo cp -p /usr/local/lib/anden/publish.py /usr/local/lib/anden/publish.py.pre-ghcr`; `sudo install -o root -g root -m 0644 deploy/docker/publish.py /usr/local/lib/anden/publish.py.new`; `sudo mv /usr/local/lib/anden/publish.py.new /usr/local/lib/anden/publish.py`. The oneshot unit invokes it with Python each time; no daemon-reload is needed. It will not publish a revision lacking the new successful digest receipt.
3. Confirm package-write permission for the workflow; merge only after this preparation. Once the first image exists, mark the package public in GitHub **before the reference host can pull it**. Confirm anonymous pull via `docker --config "$(mktemp -d)" pull ghcr.io/air17/anden@sha256:<digest-from-Verified-image-job>`. Partial retries can reuse successful job results and an unexpired image artifact from the same run. If that artifact has expired or main has moved, start a fresh workflow on main.
4. The watcher still checks the authorized workflow, exact main SHA, job results and root-approved Compose. It pulls the successful receipt's full digest, verifies the embedded revision, tags it for local retention, then switches release and checks local boards plus public service-worker content. Normal releases never rebuild on the host. For the first private GHCR publication only, an operator may temporarily put the reviewed full SHA in root-owned `/usr/local/lib/anden/ghcr-bootstrap-sha` (0600). A failed anonymous pull then allows a local build only for that SHA, and only after the same tests and registry receipt succeeded. Remove the permit after rollout; later releases require a working registry pull. Check `systemctl status anden.service`, `journalctl -u anden-deploy -u anden` and that /release.txt reports the intended SHA/run/attempt. Do not log admin links or credentials.
5. Rollback: failed switch triggers an automatic switch to the prior release. For manual recovery, stop the deployment timer/path and wait for any active oneshot to finish; repoint /srv/anden/current atomically to the recorded, existing release, restart anden.service and check both boards. To return to the **old deployment protocol**, also revert this change on main and restore the saved trusted publisher atomically before re-enabling the timer/path. Never delete existing volumes or overwrite state as part of a code rollback. Keep the prior host image and release until service has been verified.

The existing optional Hermes scheduled analysis stays separate, unchanged and outside this PR. No new provider abstraction, scheduler job, key, credential migration or external update is required for self-hosting. The existing host network/UID/socket policy remains intact.

## Isolation, failure and recovery

The portable default project is `anden-selfhost`; `anden` is reserved for the reference systemd host. Make validates the effective project (including .env/CLI overrides) before addressing any service. Never set `-p anden` on a portable checkout. For a side-by-side smoke installation choose a different loopback port (e.g. `ANDEN_PORT=8790`) and leave HTTPS profile off: the reference Caddy already owns 80/443. Portable named volumes/backups are **not** the host's private bind mounts. Preserve real host data separately.

Quickstart and production containers use Docker's `unless-stopped` policy. A crashed process is restarted; after a reboot Docker must start, storage must be mounted, and intentionally stopped containers stay stopped. A healthcheck reports an unresponsive process but Docker does not replace a still-running container on this signal alone. Use `make doctor`, inspect logs, then `docker compose restart api maintenance` in the intended project. Don't delete volumes or restart repeatedly for an operator outage. Reference host: keep its existing systemd unit in charge of the stack, not two competing restart managers. Check Docker and Andén units are enabled, check failed/start-limit status before a deliberate restart, and verify both boards plus worker heartbeat. There is no second host or zero-downtime guarantee.

The first deployment with the new watcher is a full switch. A later push with exactly the same non-public Git tree and healthy running services may switch the Caddy static tree without restarting either container; the release still records the newly tested digest's local tag for the next restart. Any non-public change, manual dispatch or unhealthy service forces a full switch. A staged but never activated attempt can require a fresh workflow run. If interrupted during activation the watcher consults a pending-switch journal under its normal flock; no confirmation means conservative rollback to the retained predecessor. A valid confirmation finalizes the completed release. A missing retained release or unexpected current pointer is an operator intervention, never a guess. A leftover lock *file* is not a held lock. Do not remove it. Kernel/disk failure still requires external backups; power-loss and storage integrity are not guaranteed.

For manual cutback use the separately reviewed helper, not commands from a fetched release:
```sh
sudo install -o root -g root -m 0755 deploy/docker/rollback.sh /usr/local/lib/anden/rollback.sh
sudo /usr/local/lib/anden/rollback.sh "$PREVIOUS"
```
`PREVIOUS` is the recorded absolute retained release. The helper validates the local image, stops both triggers, waits for queued/running/activating work, acquires the same publisher lock, checks the release again and refuses an unresolved transaction. After verification, the operator explicitly restores the correct protocol and re-enables path/timer. Do not run `make down` on the reference production stack.

## Public route gate (operator-installed publisher)

The trusted publisher is installed separately from the Git checkout and is intentionally not replaced by CI. The updated script now preflights the staged public routes and fingerprinted entry scripts/styles, then compares the actual public HTTPS responses to the staged bytes before writing the release receipt. Missing assets, 404, redirects, stale/wrong content, or failed requests trigger the existing rollback to the retained release. Rollback validates the routes that the older revision actually shipped. CI also checks public pages, canonical URLs, the sitemap, robots, worker and manifest after the receipt; this independent check works even with an older installed publisher, but automatic host rollback requires the updated publisher to be installed.

Update the trusted script as the server operator only, after reviewing the exact tested checkout. The following installation holds the same nonblocking release lock as the watcher; if a deployment is in progress it refuses to replace the script. It preserves the previous root-owned script and does not change application data or restart the current release.

```sh
# Run from the reviewed checkout on the reference host:
git rev-parse HEAD
sudo flock -n /srv/anden/lock sh -c '
  set -eu
  cp -p /usr/local/lib/anden/publish.py /usr/local/lib/anden/publish.py.pre-route-gate
  install -o root -g root -m 0644 "$1" /usr/local/lib/anden/publish.py.new
  mv /usr/local/lib/anden/publish.py.new /usr/local/lib/anden/publish.py
' sh "$(pwd)/deploy/docker/publish.py"
sudo cmp deploy/docker/publish.py /usr/local/lib/anden/publish.py
```

If the lock is held, wait until the current deployment completes, then retry. Do not copy unreviewed repo code into the privileged publisher path. The next normal deployment automatically uses the gate. If necessary, restore the saved script only under the same lock.
