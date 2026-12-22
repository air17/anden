# Installation

Install Docker Engine 25+ and Compose v2.24.4+ (or current Docker Desktop); Git is needed for the repository configuration. No Python, Node, Make or LLM subscription is required for the quick start.

```sh
git clone https://github.com/air17/anden.git
cd anden
docker compose up -d
docker compose ps
```

Open **http://localhost:8788/**. Use that exact hostname for administrator enrollment. The API starts from bundled catalogues. The separate maintenance worker attempts missing catalogue and GTFS downloads on startup, then follows its Madrid schedule. The server remains usable if an operator is down; missing timetables are never fabricated. A green container health check means local HTTP is ready, not that every operator is reachable.

Compose pulls the public `ghcr.io/air17/anden:latest` when available. With a build context as fallback, a first install before publication or on an unsupported platform can build from the checkout (requires access to base images and the package index). For an explicit source build: `docker compose build && docker compose up -d --pull never`. Published CI images currently target Linux/amd64; use a native source build on other architectures. To use a pinned digest from the registry, set `ANDEN_IMAGE` in .env.

Named volumes keep state across restarts and `docker compose down`. Never use `down -v` on an instance with real data. Local enrollment: `make admin` (or `docker compose exec -T api python admin_control.py issue`). The **private, single-use** link expires within 24 hours; do not paste it in issues or logs. Neither the public board nor the admin shell grants admin privileges.

See [configuration](configuration.md), [public deployment](deployment.md) and [operator features](operator.md).

Use Docker Compose directly for a Docker-only install. The optional Make commands additionally need Make and Python 3 for the reserved-project guard. Never set the portable project name to `anden`.
