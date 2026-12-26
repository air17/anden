# Andén

**Your next ride in Madrid.** A lightweight, mobile-first PWA for Metro de Madrid, Cercanías Madrid and city/interurban buses. Rail boards include line filters and offline snapshots; the [bus board](docs/bus-preview.md) adds a stop map, search and operator arrival estimates.

**[Open Andén →](https://anden.air17.eu.org)** · [Metro](https://anden.air17.eu.org/) · [Cercanías](https://anden.air17.eu.org/renfe/) · [Buses](https://anden.air17.eu.org/bus/) · [Report an issue](https://github.com/air17/anden/issues)

<p align="center">
  <img src="docs/screenshots/metro.png" width="310" alt="Andén Metro page on a phone">
  <img src="docs/screenshots/cercanias.png" width="310" alt="Andén Cercanías page on a phone">
</p>

## Try it locally

```sh
git clone https://github.com/air17/anden.git
cd anden
docker compose up -d
```

Open [Metro](http://localhost:8788/), [Cercanías](http://localhost:8788/renfe/) or [Buses](http://localhost:8788/bus/). Docker creates private storage and starts the catalogue/GTFS worker. No account, API key, domain, Hermes or .env file is required to start. Authenticated blue-bus estimates require an EMT MobilityLabs app; otherwise the board labels its fallback explicitly. Live boards and dataset refreshes need operator access. The default installation is accessible only on this computer.

| Goal | Command |
| --- | --- |
| Start / stop (keep data) | `make up` / `make down` |
| Develop with offline fixtures and reload | `make dev` |
| Deploy on your own Docker host | `make deploy` |
| Update / inspect | `make update` / `make doctor` |
| Test / see logs | `make test` / `make logs` |
| Private admin link | `make admin` |
| Back up / restore into empty storage | `make backup` / `make restore ARCHIVE=…` |

For HTTPS, copy `.env.example` to `.env`, set `DOMAIN` and run `docker compose --profile https up -d`. For a production overlay use `COMPOSE_PROFILES=https make deploy`. No changes to an existing host Caddy are required by the quick start.

[Installation](docs/installation.md) · [Development](docs/development.md) · [Deployment and host migration](docs/deployment.md) · [Architecture and data sources](docs/architecture.md) · [Configuration](docs/configuration.md) · [Backup](docs/backup.md) · [Troubleshooting](docs/troubleshooting.md) · [Operator handbook](docs/operator.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

Andén is independent of Metro de Madrid, Renfe and CRTM. Timetables and offline snapshots are not live predictions.

Metro and Cercanías include optional geographic [station and line maps](docs/rail-maps.md).
