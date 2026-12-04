# Satellite gap spike (task 24, T2)

Run 3 Dec 2026 with `scripts/satellite-spike.mjs` (local only, no app change). Six public city points from `public/js/cities.js` (Laoag, Manila, Cebu, Davao, Iloilo, Baguio), Open-Meteo satellite API, 1 Jan 2020 to 2 Dec 2026, compared with NASA POWER for Jan to Oct 2026. Re-run: `NODE_USE_ENV_PROXY=1 node scripts/satellite-spike.mjs > out.json`.

## Why Manila has no months

**Cause, shown in the hourly data.** The app asks for the API's daily sum (`shortwave_radiation_sum`). That sum is null for the whole day if any one hour is null. Since 1 Jan 2026 the hourly series has nulls in the hours near sunrise and sunset, so almost every day loses its sum.

| Manila, hourly nulls | 06:00 | 07:00 | 18:00 | 19:00 |
| --- | --- | --- | --- | --- |
| 2020, 2022, 2024, 2025 (Jan to Oct) | 0.0% | 0.0% | 0.0% | 0.0% |
| 2026 (Jan to Oct) | 59.2% | 39.8% | 85.2% | 52.6% |

- Onset is exactly 1 Jan 2026. Oct to Dec 2025 has no nulls at any of the three points checked. The 2020 to 2025 climatology is complete, so the baseline is sound; only the 2026 actuals are affected.
- It depends on place. Share of daylight hours (06 to 18) null, Jan to Oct 2026: Manila 6 to 22% (12 to 31 days of every month hit), Laoag and Cebu a few percent, Davao, Iloilo and Baguio about 0 to 3% (a handful of days a month). Iloilo's nulls fall at 13:00 and 14:00 instead of the edges. That matches the first-run table in `docs/SOURCE-HEALTH.md`.
- The edge hours carry little energy, so a day with 2 to 4 of them null still has about 95% of its energy measured.
- Recent days: the last 12 or so days of the series are null everywhere (satellite latency). That is a normal lag and not the 2026 fault.
- I can say when and where. I cannot say why Open-Meteo's 2026 feed drops these hours (Himawari scan segments, a change of processing stream, or a masking rule). I did not check Open-Meteo's changelog or issue tracker, and the API responses give no reason; a question to them would settle it.

## Other products

Same endpoint, Manila, April 2026, hourly, share of the 390 daylight hours (06 to 18) null:

| `models=` | Result |
| --- | --- |
| `satellite_radiation_seamless` (the app today) | 86 of 390 null |
| `jma_jaxa_himawari` | identical to seamless (seamless resolves to it here) |
| `eumetsat_sarah3`, `eumetsat_lsa_saf_msg`, `eumetsat_lsa_saf_iodc` | HTTP 400, "No data is available for this location" |
| `nasa_goes` | not a valid model name |
| `era5`, `ecmwf_ifs`, `best_match` | complete, but reanalysis or forecast model data; excluded in CLAUDE.md |

So there is no second Open-Meteo satellite product for the Philippines. Himawari through `satellite_radiation_seamless` is the only one, and `jma_jaxa_himawari` returns the same days.

## What fixes it without leaving Himawari: ask for hourly, rebuild the day

Fetch `hourly=shortwave_radiation` and sum the day in the browser. For a day with null hours, scale the valid hours by the typical share of daily energy that sits in the missing hours (this location, this calendar month, from complete days 2020 to 2025): `day = sum(valid hours) / (1 - typical share of the missing hours)`. Drop a day if more than 4 daylight hours are null or the valid hours carry under 70% of a typical day.

**Mask test** (does the fill add error?). On the complete 2020 to 2025 data, blank 06, 07, 18 and 19 on every day, rebuild, compare with the true daily sum:

| Fill method | Day mean bias | Day median error | Day 95th pct error | Monthly mean bias | Worst month |
| --- | --- | --- | --- | --- | --- |
| Linear interpolation | +5.8 to +6.6% | 5.8 to 6.7% | 7.5 to 10.1% | +5.7 to +6.6% | 6.8 to 8.1% |
| **Typical hour share** | **0.0%** | **0.3 to 0.5%** | **1.8 to 2.2%** | **+0.1 to +0.2%** | **0.4 to 1.0%** |

Linear interpolation reads about 6% sunny, more than the 5-point "uncertain" gap, so it is not usable. The share fill has no bias on this test. Caveat: the profile and the test use the same 2020 to 2025 days (it holds only typical hour shares, not the days' own values), and the real 2026 gaps are cloud-dependent in ways a mask is not. Treat 0.2% as a floor.

**Months covered at 80% of days, Jan to Oct 2026** (current daily sum, and share fill with up to 4 null daylight hours):

| City | Today | Share fill |
| --- | --- | --- |
| Laoag | 2 | 10 |
| Manila | 0 | 10 |
| Cebu | 5 | 10 |
| Davao | 7 | 10 |
| Iloilo | 8 | 10 |
| Baguio | 9 | 10 |

(Dropped days under share fill: 15 to 18 of 2,528 per city, the satellite-latency tail and a few whole-day gaps.)

**Monthly weather index against NASA POWER's index** (months at 80% or more; both sides use their own climatology, so each source's absolute bias cancels). Mean absolute gap, mean signed gap (satellite minus NASA) and months over the 5-point "uncertain" line:

| City | Today: months, mean abs, bias, over 5 | Share fill: months, mean abs, bias, over 5 |
| --- | --- | --- |
| Laoag | 2, 1.5, +1.3, 0 of 2 | 10, 2.8, +1.4, 2 of 10 |
| Manila | 0 | 10, 2.3, -0.8, 1 of 10 |
| Cebu | 5, 5.6, +3.4, 3 of 5 | 10, 3.5, +1.6, 3 of 10 |
| Davao | 7, 3.5, +1.2, 2 of 7 | 10, 3.1, +2.4, 3 of 10 |
| Iloilo | 8, 5.5, +3.4, 3 of 8 | 10, 5.8, +3.6, 4 of 10 |
| Baguio | 9, 4.4, +2.1, 4 of 9 | 10, 3.7, +1.1, 5 of 10 |

Points. (1) The filled months agree with NASA about as well as the months the app uses today; Manila, with the worst fill load, agrees best. (2) Iloilo, Baguio and Cebu disagree with NASA by more than 5 points in about a third to a half of months with or without the fix, up to 16.8 points at Iloilo. That is a source disagreement already in the app and is not caused by the fill. Those months are "uncertain" today and would stay so. (3) Baselines barely move: the 12-month satellite climatology changes by 0.1 to 0.3% at five points and 3.3% at Iloilo (its 13:00 and 14:00 nulls carry more energy).

## Cost of the fix

- The hourly request for 1 Jan 2020 to today is 1.45 MB raw, about 217 KB gzipped (browsers get gzip), against about 10 KB gzipped for the daily series. It answered in about 1.6 s here. The app's 45 KB estimate in `weather.js` would be stale.
- Still one call to `satellite-api.open-meteo.com` with rounded coordinates. No new host, no new data sent.
- Code touched if adopted: `fetchSatellite` and `parseSatellite` in `weather.js`, a share-fill helper in `calc.js` (pure, with golden tests, including the masked-day test above), `sw.js` version, the CSP is unchanged. The same baseline would be built from filled days, so 2020 to 2025 is unchanged where complete.

## Decision (Fred)

Switching the satellite request from the daily sum to hourly with share fill is a change to how an approved source is read, and CLAUDE.md asks first on any irradiance source change and on thresholds. The source stays Himawari through Open-Meteo, the `models` value is the same, the 5-point test is unchanged.

- **Adopt hourly with share fill** (about 217 KB gzipped instead of 10 KB, 10 of 10 months for the six cities, no new bias on the mask test). Build as its own ticket with golden tests first.
- **Keep the daily sum and NASA fallback** (the app stays as is; Manila weather calls stay NASA only, "inferred", and cannot mark a month lower). Cost: nothing to build, and the monthly source-health run keeps reporting the gap.
- **Ask Open-Meteo why first** and decide after. Cheap, and it would say whether the hours come back on their own.

**Decided 4 Dec 2026: Fred adopted hourly with share fill.** Built in `calc.js` (`hourProfile`, `dailyFromHourly`) and `weather.js`; see task 24 T2 in `docs/NEXT.md`.
