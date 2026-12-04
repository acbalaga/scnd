# SCND

**Your second meter.** A free, private checker for Philippine rooftop solar owners: **S**olar performance, **C**onsumption split, **N**et-metering bill, **D**egradation.

[![Live site](https://img.shields.io/badge/live-myscnd.app-FFC83D?labelColor=0E1B2C)](https://myscnd.app)
[![Tests](https://github.com/acbalaga/scnd/actions/workflows/test.yml/badge.svg)](https://github.com/acbalaga/scnd/actions/workflows/test.yml)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-0B5FB0)](LICENSE)
![No backend](https://img.shields.io/badge/backend-none-17794F)

**Use it:** https://myscnd.app (tap "Try an example" to see a full result with made-up numbers, no typing).

[![SCND in 14 seconds: the PR dial and the findings sheet. Click for the full 98-second tour.](docs/media/scnd-teaser.gif)](docs/media/scnd-tour.mp4)

*Teaser above. Full tour with captions (98 s, 1080p, no sound): [`docs/media/scnd-tour.mp4`](docs/media/scnd-tour.mp4).*

An owner types their system details once and a few numbers from each bill and inverter app. SCND says whether the system is producing what it should, whether a shortfall was the weather or the system, what the export credit is worth, and what to ask the installer. It never gives a verdict, only questions.

Static site on Cloudflare (Workers static assets, no server code). No backend, no accounts, no database, no cookies. The owner's bills and kWh stay in the browser; the one exception is the weather check, which sends the location rounded to 0.1° and a date range.

Start here if you are working on the code: `CLAUDE.md` (project rules), `docs/SPEC.md` (spec), `docs/NEXT.md` (task queue), `docs/DEPLOY-GATE.md`.

## Screenshots

Taken on 4 Dec 2026 from "Try an example" (a made-up 5.5 kWp system in Manila, two bills). Rates and pesos in them are example figures, not anyone's tariff.

| Landing | One bill's answer |
| --- | --- |
| [![Landing page: "Is your solar doing its job?", with Check my system and Try an example](docs/media/landing.png)](docs/media/landing.png) | [![A bill's answer: PR dial at 0.70, "A bit low. Worth watching, not worrying.", and why the bill is not zero](docs/media/result.png)](docs/media/result.png) |
| **Findings sheet for the installer** | **Payback against the promise** |
| [![Findings sheet: summary, system, performance by billing period and questions for the installer](docs/media/findings.png)](docs/media/findings.png) | [![Payback so far: savings to date and a chart of savings over time](docs/media/payback.png)](docs/media/payback.png) |

On a phone, dark mode:

[![SCND on an iPhone in dark mode: landing and the PR dial](docs/media/phone-dark.png)](docs/media/phone-dark.png)

## What it does

| | Feature |
| --- | --- |
| F1 | Performance ratio (PR) per bill against a typical year's sun, with a wider dry-season amber band. PR is the energy the panels made over what healthy panels of that size would make in the same sun |
| F2 | Bill decoder: import, export credit at the generation charge, and why fixed charges keep the bill above zero (plain-English walk-through) |
| F3 | Findings sheet: a one-page report (summary, system, performance table, numbered questions, information requested, basis and limitations, notes space) for the installer, no installer names |
| F4 | Weather or system: satellite and NASA POWER cross-checked, labelled "uncertain" or "inferred" when they disagree or one is missing |
| F5 to F7 | Energy split, savings against the promised payback (chart with hover, table view and payback time at your own pace), load-shift value |
| F8 | Year-over-year degradation against the module warranty, after 13 months of bills |
| F9 | Hybrid systems: battery round-trip efficiency, implied house load, battery value, grid-charging flag |
| Quote check | Before any bill: expected kWh per month for the roof in a typical year, and the PR an installer's promised yearly kWh needs |

Save and load use a JSON file on the owner's own device, or the owner can tick "Keep my data on this device". "Remind me next month" downloads a calendar file. "Try an example" fills a made-up system and bills so a first-time owner sees a full result in one tap. The installed app opens offline (service worker). Seven plain-HTML guides sit under `/guide/` (reading the bill, why the bill is not zero, app vs bill, what PR means, how SCND works, checking a solar quote, about).

## Status

As of 4 Dec 2026.

| | |
| --- | --- |
| Site | Live at https://myscnd.app since 2 Oct 2026, in beta. Personal project, built and run by one person |
| Code | 286 golden-case tests pass (`node --test`, no dependencies), run on every push. Static assets only since 14 Nov 2026 (no Worker script) |
| Features | F1 to F9 and the quote check are built. Typical-year sun scaled to Global Solar Atlas (4 Dec 2026), with a dated caution where NASA's monthly shape still differs |
| Not yet verified | A real first-time owner finishing setup plus one bill in under 5 minutes on a phone (`docs/FIRST-RUN-TEST.md`). Printing the findings sheet from Safari on an iPhone. A hand smoke test of the live site from a phone ([acbalaga/scnd#52](https://github.com/acbalaga/scnd/issues/52) has the owner checklist) |
| Open | Keyboard shortcuts (proposal waits for a decision), DNS and dashboard items in [acbalaga/scnd#52](https://github.com/acbalaga/scnd/issues/52). Full queue in `docs/NEXT.md` (latest: section 24, decisions and tickets of 3 Dec 2026) |
| Deferred to v2 | Brand CSV import, screenshot OCR of bills (see `docs/SPEC.md`) |

## Privacy

- User inputs never leave the browser. The only outbound calls are weather lookups to Open-Meteo and NASA POWER, made when the owner clicks "Check the weather", with the location rounded to 0.1° (about 11 km).
- The typical-year sun data is static: NASA POWER (`public/data/ph-grid.json`) scaled per 0.1° point to Global Solar Atlas (`public/data/gsa-fix.json`, CC BY 4.0, from a manual download), so F1 needs no lookup.
- The browser's local storage holds your Auto, Light or Dark choice if you pick one, and your setup and bills only if you tick "Keep my data on this device" (untick to delete them). Nothing in it is sent anywhere. There are no cookies.
- SCND runs no server code. Cloudflare serves the files and sees visitors' IP addresses, like any web host; nothing of SCND's logs or stores them.

## Stack

Plain HTML, Alpine.js (CSP build, so the CSP has no `'unsafe-eval'`) and ES modules. No build step, no framework, no bundler. All maths in one pure module, `public/js/calc.js`, with golden-case tests. Inline SVG charts, hand-rolled. Fonts self-hosted (Pixelify Sans, DSEG7 Classic, Chivo, Chivo Mono, and Source Serif 4 with Source Sans 3 for the printed sheet). Hosted as Cloudflare Workers static assets, deployed on push to `main`.

## Layout

- `public/`: `index.html`, `404.html`, `guide/` (seven plain-HTML guides), `app.css`, `manifest.webmanifest`, `sitemap.xml`, `sw.js` (offline copy, see `docs/SERVICE-WORKER.md`), `.well-known/security.txt`, `js/` (`calc.js` the formulas, `engine.js` per-bill results and cross-bill summaries, `findings.js` the sheet's questions, `data.js` save, load and the kept copy, `grid.js`, `weather.js`, `sources.js` weather-source status, `reminder.js` calendar file, `examples.js`, `cities.js`, and `app.js` the Alpine component, presentation only), `data/ph-grid.json` (typical-year sun), `data/source-status.json` (monthly weather-source check), `vendor/alpine.min.js` (Alpine 3.17.4 CSP build, MIT; no eval, so the CSP has no `'unsafe-eval'`), `fonts/` (Pixelify Sans, DSEG7 Classic, Chivo and Chivo Mono for the app, Source Serif 4 and Source Sans 3 for the printed report, plus a ₱-only file per family, all SIL Open Font Licence 1.1, licences alongside), `icons/` (logo and app icons). Everything is self-hosted so the page makes no third-party request
- `public/_headers`: the security headers, CSP included, for every file (there is no Worker script; `wrangler.jsonc` serves `public/` as static assets)
- `scripts/`: `build-grid.mjs` (builds the sun grid), `source-health.mjs` (monthly weather-source check, run by `.github/workflows/source-health.yml`), `sw-version.mjs` (service-worker version), `gen-poa-reference.py` (pvlib reference cases), `gen-logo.mjs`, `gen-icons.mjs` and `gen-og.mjs` (logo, app icons, share image), `fetch-fonts.py` (Chivo files and the ₱-only cuts)
- `test/`: golden-case tests
- `docs/`: spec, task queue, deploy gate, custom domain guide, feedback form setup, audits (`docs/RATE-LIMITING.md` is kept as a record of the retired limiter)

## Develop

- Tests: `node --test` (no dependencies). They also run on every push (`.github/workflows/test.yml`).
- Run locally: `npx wrangler dev`
- Rebuild the sun grid: `NODE_USE_ENV_PROXY=1 node scripts/build-grid.mjs` (the env var is only needed behind an HTTP proxy)
- After changing a file the service worker lists: `node scripts/sw-version.mjs` (a test fails until you do)
- Weather-source check by hand: `NODE_USE_ENV_PROXY=1 node scripts/source-health.mjs`
- Regenerate the pvlib reference cases: `python3 scripts/gen-poa-reference.py` (needs `pip install pvlib`)

## Deploy

Cloudflare Workers, Git-connected. Every push to `main` deploys to https://myscnd.app (custom domain, production only, live 2 Oct 2026). Preview URLs and the `scnd.<account>.workers.dev` address are off (`preview_urls` and `workers_dev` are `false` in `wrangler.jsonc`, 2 Oct 2026). Domain notes are in `docs/CUSTOM-DOMAIN.md`.

Pages and files are static assets: no Worker script runs, so there is no daily request cap to run out of (static asset requests are free and unlimited on the Free plan). The in-code rate limiter was retired on 14 Nov 2026 for this reason (ticket #37); `docs/RATE-LIMITING.md` keeps the record. Tests run on every push (`.github/workflows/test.yml`), and `docs/DEPLOY-GATE.md` has the Cloudflare build command that stops a failing commit from deploying.

## Feedback

The footer's "Give feedback" link is a `mailto:` to contact@alfredbalaga.com, built by `public/js/feedback.js` (4 Dec 2026, replacing the Google Form). It opens a draft in the visitor's own mail app with a subject, a short prompt, the page and the browser name filled in, and nothing typed into SCND. It is a link, not a request the app makes. The same address takes issues and security reports (also in `/.well-known/security.txt`).

## Sources decision (29 Sep 2026)

Against Global Solar Atlas long-term monthly GHI, 2020 to 2023:

| Source | Worst wet-season bias | Month-to-month agreement with NASA (r) |
| --- | --- | --- |
| NASA POWER | ±4.8% (PASS) | n/a |
| Open-Meteo satellite (Himawari) | +13.1% (FAIL, but consistent) | 0.90 to 0.96 |
| Open-Meteo archive (reanalysis) | +11.8% (FAIL, Manila) | 0.81 to 0.89 |

Decision: NASA POWER climatology for the typical year (F1). Himawari as a ratio to its own 2020 to 2025 baseline for the weather index (F4), cross-checked against NASA. Reanalysis dropped. The spike pages and the `/api/pvgis` and `/api/gsa` proxy routes are in git history (last at commit `fba1128`).

## Media

`docs/media/` holds the README screenshots, the teaser GIF and the captioned tour (`scnd-tour.mp4`, 1920×1080, 30 fps, H.264, no audio track). All were recorded on 4 Dec 2026 with Playwright against a local copy of `public/`, using the built-in examples only, so no real owner's data appears. The weather step in the tour used a live check, so its index will differ if re-recorded. Re-take them after a visible UI change.

## Licence

SCND's code is © 2026 Alfred Balaga, licensed under the GNU Affero General Public License v3.0 (`LICENSE`). You may read, change and reuse it. If you run a modified copy as a website, you must offer its source to the people who use it, so a copy cannot quietly drop the privacy promise.

Third-party parts keep their own licences:

- `public/vendor/alpine.min.js`: Alpine.js CSP build, MIT.
- `public/fonts/`: Pixelify Sans, DSEG7 Classic, Chivo, Chivo Mono, Source Serif 4 and Source Sans 3, SIL Open Font Licence 1.1 (licence files alongside).
- Sun and weather data: NASA POWER (NASA Langley Research Center, free to use), Global Solar Atlas 2.0 (Solargis for the World Bank Group, ESMAP, CC BY 4.0) and Open-Meteo (CC BY 4.0), credited in the app footer and the method guide.
