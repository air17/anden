# Contributing


Bug reports should include the network, station, selected lines, approximate time, UI language, and what you expected to see. Screenshots help, but avoid sharing precise location or private browser data. For code changes, preserve the distinction between source predictions, timetable data, calculated countdowns, and offline snapshots; run the relevant unit and browser tests before opening a pull request.

Start with [development](docs/development.md). Run `make test` before opening a PR. Do not commit .env files, private links, address/usage data or backup archives.

### Localized search pages

The three board templates live in `public/metro/index.html`, `public/renfe/index.html`, and `public/bus/index.html`. After editing them, run `node scripts/build_seo_pages.mjs` to regenerate the root alias, all 18 language-specific entry pages, and the sitemap. Edit the localized SEO copy in that generator, not the generated files. `node scripts/build_seo_pages.mjs --check` detects stale generated pages in CI. The normal URLs remain locale-adaptive; explicit language URLs open in that language, with their own canonical and reciprocal `hreflang` links.
