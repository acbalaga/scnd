# Benchmark against similar sites (3 Dec 2026)

Requested by Fred: check myscnd.app against sites of the same kind and list gaps. Read with Firecrawl on 3 Dec 2026, plus `curl` on the live headers. Tickets are in `docs/NEXT.md` task 24.

## Who else is in this space

| Site | What it does | Model | Note for SCND |
| --- | --- | --- | --- |
| calculators.ph (solar panel calculator) | Pre-purchase payback from an average bill | Ads, cookie banner, Google Site Kit | Flat 4.5 sun hours a day for the whole country and preset Meralco rates. Ranks with a year in the title ("2026") and long FAQ-style copy under the tool. |
| SolarNRG, Blucid, getsolarphilippines, solarhomeph, renewable-energy.ph, aedoconstruction | Pre-purchase sizing and savings | Installer lead generation | All start from "enter your Meralco bill" and end at a quote request. |
| SunSPOT (UNSW, Australia) | Pre-purchase sizing, battery payback | Not for profit, government backed | Leads with "privately and simply" and "you won't get any sales calls afterwards"; shows who stands behind it; one-tap "share with a friend". |

**Finding.** Every Philippine tool found answers "should I buy, and how big?". None checks an installed system against its own bill, so SCND's post-install niche is open. The search traffic is pre-purchase ("solar calculator Philippines"), so the quote-check guide is the natural way in from search.

## Gaps on myscnd.app

1. **Trust line.** SunSPOT's strongest line is the promise of no sales calls. SCND says "free" and "stays in this browser" but never says it has no installer ties and makes no sales calls, which is the first worry of an owner who has just been sold a system. There is no About page saying who built it and why (the name sits in the privacy fold only).
2. **Search basics.** No structured data (JSON-LD) on any page. The live `robots.txt` is Cloudflare's managed file with comments only: no `Sitemap:` line, so `sitemap.xml` (live, 200) is not advertised. The home title "SCND: your second meter" carries no search words ("solar", "Philippines").
3. **HSTS.** The live response on 3 Dec 2026 carried CSP, `nosniff`, `no-referrer`, COOP, `X-Frame-Options` and `Permissions-Policy`, but no `Strict-Transport-Security`, although NEXT.md task 14 records HSTS as on in the dashboard. HTTP to HTTPS (301) works. Worth confirming in the dashboard; `_headers` can carry it either way.
4. **Tip placement.** The footer carried "Tip on Ko-fi" on the landing page. Fixed in this commit: the ask shows only under the findings sheet.

## What already matches or beats them

No cookie banner because there are no cookies, no ads, no lead form. Strict CSP. Works offline. Six plain-English guides with dated sources. Light and dark themes. A one-page findings sheet nobody else offers.

## Not checked

Lighthouse scores (the run was blocked in this session), a real phone, and the Search Console view.
