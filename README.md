# SCND

**Your second meter.** A free, private checker for Philippine rooftop solar owners: **S**olar performance, **C**onsumption split, **N**et-metering bill, **D**egradation.

[![Live site: myscnd.app](docs/media/badges/live.svg)](https://myscnd.app)
[![Tests](https://github.com/acbalaga/scnd/actions/workflows/test.yml/badge.svg)](https://github.com/acbalaga/scnd/actions/workflows/test.yml)
[![Licence: AGPL-3.0](docs/media/badges/licence.svg)](LICENSE)
![Backend: none](docs/media/badges/backend.svg)

**Use it:** https://myscnd.app (tap "Try an example" to see a full result with made-up numbers, no typing).

[![SCND in 14 seconds: the PR dial and the findings sheet. Click for the full 98-second tour.](docs/media/scnd-teaser.gif)](docs/media/scnd-tour.mp4)

*Teaser above. Full tour with captions (98 s, 1080p, no sound): [`docs/media/scnd-tour.mp4`](docs/media/scnd-tour.mp4).*

An owner types their system details once and a few numbers from each bill and inverter app. SCND says whether the system is producing what it should, whether a shortfall was the weather or the system, what the export credit is worth, and what to ask the installer. It never gives a verdict, only questions.

No backend, no accounts, no database, no cookies. The owner's bills and kWh stay in the browser; the one exception is the weather check, which sends the location rounded to 0.1° and a date range.

Working on the code: start with `CLAUDE.md` (project rules) and `docs/SPEC.md` (spec).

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

Live at https://myscnd.app since 2 Oct 2026, in beta. All features in the table above are built and covered by golden-case tests that run on every push. Work in progress is tracked in `docs/NEXT.md`.

## Privacy

- User inputs never leave the browser. The only outbound calls are weather lookups to Open-Meteo and NASA POWER, made when the owner clicks "Check the weather", with the location rounded to 0.1° (about 11 km).
- The typical-year sun data ships with the site (NASA POWER, scaled to Global Solar Atlas), so the PR check needs no lookup.
- The browser's local storage holds your Auto, Light or Dark choice if you pick one, and your setup and bills only if you tick "Keep my data on this device" (untick to delete them). Nothing in it is sent anywhere. There are no cookies.
- SCND runs no server code. The web host sees visitors' IP addresses, like any web host; SCND itself logs and stores nothing.

## Stack

Plain HTML, Alpine.js and ES modules. No build step, no framework, no bundler. All maths in one pure module, `public/js/calc.js`, with golden-case tests. Inline SVG charts, hand-rolled. Fonts self-hosted (Pixelify Sans, DSEG7 Classic, Chivo, Chivo Mono, and Source Serif 4 with Source Sans 3 for the printed sheet).

## Layout

- `public/`: the site, served as static files. `public/js/calc.js` holds all the formulas (no DOM, no network).
- `scripts/`: build scripts run by hand (sun grid, icons, fonts). The site never runs them.
- `test/`: golden-case tests.
- `docs/`: spec and working notes.

## Develop

- Tests: `node --test` (no dependencies)
- Run locally: `npx wrangler dev`
- After changing a file the service worker lists: `node scripts/sw-version.mjs` (a test fails until you do)

## Feedback

Use the "Give feedback" link in the site footer. Security reports: see [`/.well-known/security.txt`](https://myscnd.app/.well-known/security.txt).

## Data sources

- **Typical year (PR check):** NASA POWER climatology, scaled to Global Solar Atlas yearly sun.
- **Actual month (weather check):** Open-Meteo satellite data (Himawari), used as a ratio to its own long-term average, cross-checked against NASA POWER.

How each source is used and its limits: the in-app guide, [How SCND works](https://myscnd.app/guide/method).

## Media

Screenshots and the tour in `docs/media/` use the built-in made-up examples only (4 Dec 2026). No real owner's data appears.

## Licence

SCND's code is © 2026 Alfred Balaga, licensed under the GNU Affero General Public License v3.0 (`LICENSE`). You may read, change and reuse it. If you run a modified copy as a website, you must offer its source to the people who use it, so a copy cannot quietly drop the privacy promise.

Third-party parts keep their own licences:

- `public/vendor/alpine.min.js`: Alpine.js CSP build, MIT.
- `public/fonts/`: Pixelify Sans, DSEG7 Classic, Chivo, Chivo Mono, Source Serif 4 and Source Sans 3, SIL Open Font Licence 1.1 (licence files alongside).
- Sun and weather data: NASA POWER (NASA Langley Research Center, free to use), Global Solar Atlas 2.0 (Solargis for the World Bank Group, ESMAP, CC BY 4.0) and Open-Meteo (CC BY 4.0), credited in the app footer and the method guide.
