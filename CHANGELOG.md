# Changelog

## Unreleased

- Retain successful push deliveries across short gaps in validated incident snapshots without comparing translated text or changing normal alert eligibility.

- Separate current-station favorite toggle from the header favorites list on both networks; wider station picker and a mobile bottom sheet with separate alerts settings.

- Self-hosted installation from Compose with persistent storage, background catalogue and GTFS maintenance, and private admin enrollment.
- Local development overlay with operator fixtures and Python reload; production overlay, optional Caddy, Make commands and recovery tooling.
- GHCR release pipeline promotes the tested image. The reference server requires a reviewed, one-time watcher migration before this change is merged; see [deployment](docs/deployment.md).
