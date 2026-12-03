# Task 24 handover (3 Dec 2026)

Branch `claude/sweet-maxwell-ljgclh`, six commits on top of `main` (5dcd405). T1 was already merged. `node --test`: 249 pass at the tip, and the suite passed at every commit (each commit re-ran `scripts/sw-version.mjs` where it touched a shell file). No pull request opened.

## What changed, by ticket

| Commit | Ticket | What | Status |
| --- | --- | --- | --- |
| `894dcf2` | T2 spike | `scripts/satellite-spike.mjs` and `docs/satellite-gap-spike-2026-12-03.md`. No app change. | **Decision open** |
| `8eebd67` | T3 | `isNearCellEdge` in `grid.js`, amber note in the setup card, method-guide line, 3 boundary tests. | Done, **one flag** |
| `f4be595` | T4a | JSON-LD: `WebApplication` on home, `Article` on the six guides. 2 tests. | Done. (b) and (c) are yours |
| `71bceb0` | T5 | Trust line on the landing, `public/guide/about.html`, "About SCND" in every footer, sitemap, `sw.js`. | Built, **needs your bio review** |
| `e4748df` | T6 | `Strict-Transport-Security: max-age=31536000; includeSubDomains` in `public/_headers`, test. | Done, check after deploy |
| `d56eafc` | T7 a to d | Step rail buttons, peso comma, `role="status"`, one expectation card, early note, weather line on the answer. | Built, (e) and re-score open |

## What I need from you

1. **T2 decision.** The satellite gap is the daily sum going null when any hour is null; since 1 Jan 2026 the sunrise and sunset hours are null at some points (Manila worst, none in 2020 to 2025). Fetching hourly and rebuilding each day with a typical-share fill gives 10 of 10 months at six cities (Manila was 0) with no bias on a masked test; the call grows from about 10 KB to about 217 KB gzipped. Options: adopt it (own ticket, golden tests first), keep daily plus the NASA fallback, or ask Open-Meteo why first. Nothing in the app changed.
2. **T3 flag.** The rule is "within 0.1° of a whole-degree line" (Manila's distance plus the 0.1° rounding), with Metro Manila exempt because P0-2 checked it. It flags Bacolod, Cebu, Tacloban, Batangas, Angeles, Legazpi, Davao, General Santos and Zamboanga among the 17 city points, but **not Iloilo** (0.3° from its nearest edge). Reaching Iloilo needs 0.3°, which flags about 84% of the country. Your call.
3. **T4(b).** Approve the home `<title>`. Proposal: `SCND: free rooftop solar check for the Philippines`. Not changed.
4. **T4(c).** Add the `Sitemap: https://myscnd.app/sitemap.xml` line in Cloudflare's managed robots.txt, or turn the managed file off so a repo `public/robots.txt` can ship.
5. **T5 bio review.** Read `public/guide/about.html` end to end. The bio sentence, "no ads, no accounts and no paid tier" and "no installer pays to appear" are my draft and are promises once live.
6. **T6 after deploy.** `curl -sI https://myscnd.app/ | grep -i strict` should show one header. If the dashboard HSTS setting is on, check it is not sending a second one.
7. **T7(e).** Shortcuts: my proposal is `n` for next bill only (or `n` and `f`, or none). Not built.
8. **T7 re-score.** `/impeccable` not run. Best after the first-run test.
9. **T4a under `wrangler dev`.** `wrangler` is not installed in this container. I checked in Chromium against the exact CSP from `public/_headers` (0 violations). Run `npx wrangler dev` once if you want it confirmed there.

## Merge sequence

The commits are linear and each one's `sw.js` build hash matches its files, so merge them in order and do not cherry-pick out of order (the hash lines would conflict).

1. **Merge up to T6 first:** `git checkout main && git merge --no-ff e4748df` (or open a pull request from that commit). Everything through T6 is small, tested and does not change what the first-run test sees, except the trust line and the cell-edge note.
2. Push. Cloudflare builds; the gate runs `node --test` first (docs/DEPLOY-GATE.md). Run the T6 `curl` check.
3. **Do the T5 bio review before step 1 if you do not want the About page live yet.** It is in `71bceb0`, which is inside the T6 range. To hold it back, merge up to `8eebd67` (T3) plus `f4be595` (T4a) and wait on T5 and T6: `git merge --no-ff f4be595`. Then take `71bceb0` and `e4748df` after the review. They come in this order.
4. **Run the first-run test** (`docs/FIRST-RUN-TEST.md`) on the form as it stands after step 1.
5. **Then merge `d56eafc` (T7).** It changes the form (step rail, early tag, weather line, one card), which is why it comes after the test. It was built now only because you asked me to finish the list.
6. **T2:** no code to merge beyond the spike (it rides along in the first merge). The hourly change is a new ticket once you decide.

## Where the evidence is

- T2: `docs/satellite-gap-spike-2026-12-03.md` (tables, mask test, cost).
- T3 to T7: the status lines under each ticket in `docs/NEXT.md` section 24.
- Re-run the spike: `NODE_USE_ENV_PROXY=1 node scripts/satellite-spike.mjs > out.json`.
