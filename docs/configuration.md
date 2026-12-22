# Configuration

No .env is needed for a local instance. To override settings, copy [.env.example](../.env.example) to .env; never commit secrets. Environment exported in the shell takes precedence. Run `docker compose config -q` to validate the effective configuration without printing it.

| Setting | Default | Meaning |
| --- | --- | --- |
| ANDEN_IMAGE | ghcr.io/air17/anden:latest | Image to pull (tag or digest). Dev builds its own image. |
| ANDEN_PORT | 8788 | Bind only on 127.0.0.1; open localhost at this port. |
| DOMAIN | empty | Public hostname for optional Compose Caddy; no scheme/path. |
| ANDEN_ORIGIN | https://DOMAIN, else http://localhost:PORT | Exact origin the browser uses for signed enrollment and controls. |
| ANDEN_DEV_DATA | fixtures | Dev only: fixtures or live. |
| DEV_PORT | 8789 | Make argument/environment: dev HTTP port. |
| PROJECT | Compose project default; anden-dev in dev mode | Optional Make argument selecting your installation and volumes. |
| COMPOSE_PROFILES | none | Set to https to include Caddy; do not enable it with another TLS proxy. |

**Storage:** state → /var/lib/anden (UID 10001, mode 0700, only API); requests → /requests (API rw, worker ro); catalogues and gtfs → /var/cache/anden-{catalogues,gtfs} (worker rw, API ro). The maintenance worker never receives the private state volume. For actual Web Push you also need a dedicated VAPID key and contact under private state; it is not enabled just by setting DOMAIN. See [operator handbook](operator.md).

[Compose build and image selection](https://docs.docker.com/reference/compose-file/build/) · [Multiple Compose files](https://docs.docker.com/compose/how-tos/multiple-compose-files/).
