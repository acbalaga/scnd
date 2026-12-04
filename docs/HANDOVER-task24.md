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

## Added after review feedback (4 Dec 2026)

Three commits on top of the original six, all on the same branch and pull request.

| Commit | What |
| --- | --- |
| `8cff6fb` | Guide links in the app open in a new tab (`rel="noopener noreferrer"`, screen-reader note, small icon). Reason: a bill typed into the form lives in memory, so leaving the page loses it unless "keep my data" is ticked; a side panel does not fit a phone. Guide pages keep same-tab links to each other. |
| `1e0691e` | "Give feedback" is a `mailto:` to contact@alfredbalaga.com with the subject ("SCND feedback"), a prompt, the page and the browser name filled in (`public/js/feedback.js`, 5 tests). Nothing typed into SCND is included. The address also shows in the footer for people with no mail app. Privacy text and README updated; the Google Form is retired. |
| (this one) | Ko-fi and QR tip links are icon buttons with a visible word each ("Ko-fi", "Scan to tip"). |

**Needs your decision, the QR Ph logo.** I did not use a QR Ph logo.
- BSP's 2024 E-payments report says person-to-person transfers now use **InstaPay QR** (InstaPay logo in the centre), and the **red-blue-yellow QR Ph logo** is for merchant payments. Your code (`public/assets/qr-ph.png`) is a person's GCash InstaPay code, so the QR Ph logo would label it wrongly.
- BSP publishes no downloadable logo kit that I could find. The only PNGs the search returned were copies on news sites, which are not licensed for reuse.
- The QR button uses a plain QR glyph drawn for SCND. The image alt text now says "InstaPay QR code". If you want the QR Ph mark anyway (for example if you switch to a merchant QR), send the file from BSP or your bank and I will add it.

**Ko-fi icon.** Ko-fi's official creator kit sits on a host the sandbox proxy blocks (HTTP 403), so I used the Simple Icons Ko-fi glyph (the file is CC0; the Ko-fi mark itself is Ko-fi's trademark, and Ko-fi's help centre says creators may use its logo to promote their own page). It is inline SVG, in Ko-fi's red `#FF5E5B`, so nothing is requested. If you prefer the official PNG cup, download it from https://more.ko-fi.com/brand-assets and I will swap it in.

Merge order is unchanged: these three come after T7 in the history, so a merge up to `e4748df` still leaves them out.

## 4 Dec 2026: Fred's decisions, built

Three more commits on the same branch, all in PR #63 (merge the PR as one; they come after the tip-button commit and do not depend on each other except for the `sw.js` build hash, so keep the order):

1. `791a86c` Home title, `public/robots.txt`, About bio version B.
2. `fd55e89` T2 satellite hourly fill (`calc.dailyFromHourly`, `weather.js` fetches hourly). About 217 KB gzipped per weather call instead of 10 KB.
3. The docs commit that records the decisions (`NEXT.md`, `SOURCE-HEALTH.md`, `DEPLOY-GATE.md`, the spike doc, this file).

Closed with no code: no keyboard shortcuts; the plain QR glyph stays; HSTS checked live, one header.

**Still Fred's:**
- Global Solar Atlas monthly GHI for Iloilo, Cebu and Bacolod (T3 check).
- Cloudflare: turn off non-production branch builds (`docs/DEPLOY-GATE.md` step 4), so PRs stop showing a red Cloudflare check.
- After merge: one weather check on the live site for a Manila bill from October 2026 should read both sources. A bill that reaches the last two weeks still says "one source only" (Open-Meteo has not delivered those days yet).
- Earlier items unchanged: phone smoke test, #52 DNS items, `/impeccable` re-score after the first-run test.
