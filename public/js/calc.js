// SCND calc core. Pure functions: no DOM, no fetch, no globals. Method: docs/SPEC.md "Calculation method".
// Energy in kWh, irradiation in kWh/m2, power in kW, money in whatever currency the bill uses.
// Functions that can be fed impossible inputs return an error object { error, message } instead of a number.
// Use isError() to test for one.

export const isError = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && typeof v.error === 'string';
const err = (error, message) => ({ error, message });

const RAD = Math.PI / 180;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// Klein (1977) recommended mean day of year for each month.
const MEAN_DAY = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];
const ALBEDO = 0.2;
const STEP_H = 0.25;
const MIN_COS_ZENITH = Math.cos(85 * RAD); // caps the beam tilt factor near sunrise and sunset

// ---------- F1: plane-of-array irradiation ----------

// Monthly POA irradiation (kWh/m2/month) from monthly mean daily GHI and diffuse (kWh/m2/day).
// Integrates the month's mean day: Collares-Pereira and Rabl (global) and Liu-Jordan (diffuse) hourly
// apportioning, isotropic sky, ground albedo 0.2. azimuth: 0 = south, 90 = west, -90 = east.
// month is 1 to 12. days defaults to the calendar length (Feb = 28).
export function poaMonth({ ghi, dif, tilt, azimuth, lat, month, days }) {
  if (![ghi, dif, tilt, azimuth, lat, month].every(Number.isFinite)) return err('bad_input', 'poaMonth needs numeric ghi, dif, tilt, azimuth, lat and month.');
  if (!(month >= 1 && month <= 12 && Number.isInteger(month))) return err('bad_input', 'month must be 1 to 12.');
  if (ghi < 0 || dif < 0 || dif > ghi) return err('bad_input', 'Need 0 <= diffuse <= GHI.');
  if (tilt < 0 || tilt > 90) return err('bad_input', 'tilt must be 0 to 90 degrees.');
  const nDays = days ?? DAYS_IN_MONTH[month - 1];
  const decl = 23.45 * Math.sin(((360 * (284 + MEAN_DAY[month - 1])) / 365) * RAD) * RAD;
  const phi = lat * RAD, beta = tilt * RAD, gamma = azimuth * RAD;
  const cosWs = -Math.tan(phi) * Math.tan(decl);
  if (cosWs >= 1) return 0;          // polar night
  const ws = cosWs <= -1 ? Math.PI : Math.acos(cosWs);
  const a = 0.409 + 0.5016 * Math.sin(ws - Math.PI / 3);
  const b = 0.6609 - 0.4767 * Math.sin(ws - Math.PI / 3);
  const den = Math.sin(ws) - ws * cosWs;

  const steps = [];
  let sumRt = 0, sumRd = 0;
  for (let h = -(ws * 12) / Math.PI + STEP_H / 2; h < (ws * 12) / Math.PI; h += STEP_H) {
    const w = (h * Math.PI) / 12;
    if (Math.abs(w) >= ws) continue;
    const rt = ((Math.PI / 24) * (a + b * Math.cos(w)) * (Math.cos(w) - cosWs)) / den;
    const rd = ((Math.PI / 24) * (Math.cos(w) - cosWs)) / den;
    steps.push({ w, rt, rd });
    sumRt += rt; sumRd += rd;
  }
  // Normalise so the day's steps sum to the daily value exactly.
  let daily = 0;
  for (const { w, rt, rd } of steps) {
    const i = (rt / sumRt) * ghi, id = (rd / sumRd) * dif;
    const ib = Math.max(i - id, 0);
    const cosZ = Math.sin(decl) * Math.sin(phi) + Math.cos(decl) * Math.cos(phi) * Math.cos(w);
    const cosTheta =
      Math.sin(decl) * Math.sin(phi) * Math.cos(beta) -
      Math.sin(decl) * Math.cos(phi) * Math.sin(beta) * Math.cos(gamma) +
      Math.cos(decl) * Math.cos(phi) * Math.cos(beta) * Math.cos(w) +
      Math.cos(decl) * Math.sin(phi) * Math.sin(beta) * Math.cos(gamma) * Math.cos(w) +
      Math.cos(decl) * Math.sin(beta) * Math.sin(gamma) * Math.sin(w);
    const beam = (ib * Math.max(cosTheta, 0)) / Math.max(cosZ, MIN_COS_ZENITH);
    const sky = id * (1 + Math.cos(beta)) / 2;
    const ground = i * ALBEDO * (1 - Math.cos(beta)) / 2;
    daily += beam + sky + ground;
  }
  return daily * nDays;
}

// Bills run reading date to reading date, not calendar month. Splits the days from start (included)
// to end (excluded) into calendar months. Dates are 'YYYY-MM-DD'. Periods over 62 days are rejected.
export function splitPeriod(start, end) {
  const t0 = Date.parse(start), t1 = Date.parse(end);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return err('bad_input', 'Need two valid dates.');
  const n = Math.round((t1 - t0) / 86400000);
  if (n <= 0) return err('bad_period', 'The end reading date must be after the start.');
  if (n > 62) return err('bad_period', 'A bill period is normally 25 to 35 days. This one is over 62.');
  const parts = [];
  for (let k = 0; k < n; k++) {
    const d = new Date(t0 + k * 86400000);
    const year = d.getUTCFullYear(), month = d.getUTCMonth() + 1;
    const last = parts[parts.length - 1];
    if (last && last.year === year && last.month === month) last.days += 1;
    else parts.push({ year, month, days: 1 });
  }
  return parts;
}

// POA irradiation over a bill period: each calendar month's mean day, weighted by the days it covers.
// ghi and dif are the 12 monthly means (kWh/m2/day). midMonth is the month holding the period's midpoint,
// used to pick the wet or dry PR band. midYear is the year of that midpoint (F8 pairs bills by month and year).
export function poaPeriod({ ghi, dif, tilt, azimuth, lat, start, end }) {
  const parts = splitPeriod(start, end);
  if (isError(parts)) return parts;
  let hPoa = 0, days = 0;
  for (const { month, days: d } of parts) {
    const h = poaMonth({ ghi: ghi[month - 1], dif: dif[month - 1], tilt, azimuth, lat, month, days: d });
    if (isError(h)) return h;
    hPoa += h; days += d;
  }
  const mid = new Date(Date.parse(start) + (days / 2) * 86400000);
  return { hPoa, days, midMonth: mid.getUTCMonth() + 1, midYear: mid.getUTCFullYear() };
}

// ---------- Quote check: a typical year for this roof (ticket #49, Fred, 14 Nov 2026) ----------

// Expected energy in each calendar month of a typical year at PR_BANDS.green, and the lower limit for that season's
// amber band, from the 12 monthly means. Lets an owner with no bill yet (or a buyer comparing quotes) see what panels
// this size should make here. Returns { months: [{ month, hPoa, expectedKwh, lowKwh }], hPoaYear, totalKwh, lowKwh,
// specificYield } with specificYield in kWh per kWp per year. Feb is 28 days, as in poaMonth.
export function expectedYear({ kWp, tilt, azimuth, lat, ghi, dif }) {
  if (!Number.isFinite(kWp) || kWp <= 0 || !Array.isArray(ghi) || !Array.isArray(dif) || ghi.length !== 12 || dif.length !== 12) return err('bad_input', 'Need kWp > 0 and 12 monthly ghi and dif values.');
  const months = [];
  for (let m = 1; m <= 12; m++) {
    const h = poaMonth({ ghi: ghi[m - 1], dif: dif[m - 1], tilt, azimuth, lat, month: m });
    if (isError(h)) return h;
    const floor = isDrySeason(m) ? PR_BANDS.amberDry : PR_BANDS.amberWet;
    months.push({ month: m, hPoa: h, expectedKwh: kWp * h * PR_BANDS.green, lowKwh: kWp * h * floor });
  }
  const sum = (k) => months.reduce((t, x) => t + x[k], 0);
  const totalKwh = sum('expectedKwh');
  return { months, hPoaYear: sum('hPoa'), totalKwh, lowKwh: sum('lowKwh'), specificYield: totalKwh / kWp };
}

// The PR an installer's promised yearly kWh implies for this roof and location: promised / (kWp x yearly POA sun).
// Compare with PR_PLAUSIBLE_MAX: above it, the promise is more than panels this size can make here.
export function impliedPr({ promisedKwhYear, kWp, hPoaYear }) {
  if (![promisedKwhYear, kWp, hPoaYear].every(Number.isFinite) || promisedKwhYear <= 0 || kWp <= 0 || hPoaYear <= 0) return err('bad_input', 'Need promised kWh, kWp and yearly sun above zero.');
  return promisedKwhYear / (kWp * hPoaYear);
}

// ---------- F1: performance ratio and bands ----------

// PR = E_inverter / (kWp x H_POA). Use PV yield, not inverter AC output, for hybrids (F9).
export function performanceRatio({ eKwh, kWp, hPoa }) {
  if (![eKwh, kWp, hPoa].every(Number.isFinite) || eKwh < 0) return err('bad_input', 'Need numeric energy >= 0, kWp and POA irradiation.');
  if (kWp <= 0 || hPoa <= 0) return err('bad_input', 'kWp and POA irradiation must be above zero.');
  return eKwh / (kWp * hPoa);
}

// Expected monthly energy for a given reference PR (typical-year F1 answer).
export function expectedEnergy({ kWp, hPoa, pr }) {
  if (![kWp, hPoa, pr].every(Number.isFinite) || kWp <= 0 || hPoa < 0 || pr <= 0) return err('bad_input', 'Need kWp > 0, POA >= 0 and PR > 0.');
  return kWp * hPoa * pr;
}

// Green >= 0.75 all year. Amber floor is 0.65 in Jun to Oct and 0.62 in Nov to May.
// The lower dry-season floor allows for NASA POWER reading up to ~8% low in the dry season
// (README "Spike 2 result"). Decided by Fred, 29 Sep 2026. Tunable: change here only.
export const PR_BANDS = { green: 0.75, amberWet: 0.65, amberDry: 0.62 };
export const isDrySeason = (month) => month >= 11 || month <= 5;

export function prBand(pr, month) {
  if (!Number.isFinite(pr) || !Number.isInteger(month) || month < 1 || month > 12) return err('bad_input', 'Need a numeric PR and a month 1 to 12.');
  const amber = isDrySeason(month) ? PR_BANDS.amberDry : PR_BANDS.amberWet;
  return pr >= PR_BANDS.green ? 'green' : pr >= amber ? 'amber' : 'red';
}

// Which PR a bill is judged on (Fred, 30 Sep 2026, docs/NEXT.md task 11). Once the weather check gives a call that
// is not "uncertain", the bill is judged on weather-adjusted PR, so a cloudy month does not read as a fault. With no
// call, or an uncertain one, it stays against a typical year. An inferred call (one source) is used only where it does not
// lower the bill's band (see INFERRED_RULE below).
// pr and expectedKwh are the typical-year values; call is weatherCall's result or null; month (1 to 12, the bill's
// midpoint) picks the season's bands and is needed when the call is inferred.
// Returns { pr, expectedKwh, basis: 'weather' | 'typical' }. Adjusted PR = pr / WI (same as PR on H_POA x WI).
// A PR above this is more than panels can make in practice (heat, wiring, inverter and soiling losses always apply),
// so it points at a wrong input: dates, kWh, panel size, or the weather data. Decided by Fred, 1 Oct 2026.
export const PR_PLAUSIBLE_MAX = 0.90;
export const prTooHigh = (pr) => Number.isFinite(pr) && pr > PR_PLAUSIBLE_MAX;
// A PR below this is a typo or a system that was off, not a weather or performance reading (pre-launch audit M-8:
// a decimal comma, "1.250,5", reads as 1.25 kWh and gave PR 0.00, "Low this month"). Shown as "check numbers",
// never red, so it cannot count toward the two-low-months flag. Decided by Fred, 31 Oct 2026.
export const PR_PLAUSIBLE_MIN = 0.30;
export const prTooLow = (pr) => Number.isFinite(pr) && pr < PR_PLAUSIBLE_MIN;

// When the weather adjustment alone lifts PR above PR_PLAUSIBLE_MAX (the typical-year PR is plausible), the weather
// index is the suspect, not the owner's numbers: judge on the typical year and say why (weatherRejected, prWeather).
// Seen with real data: Manila, Aug 2026, NASA POWER alone (satellite gap) gave an index of 0.66. Fred, 1 Oct 2026.
// INFERRED_RULE (ticket #40, Fred, 14 Nov 2026): an index from one source with no cross-check may clear a low month (a
// cloudy stretch explains it) but may not make a month read worse than its typical-year band. When it would, the bill
// stays on the typical year and says why (inferredRejected, prWeather). Manila had almost no satellite data from January
// to October 2026, and NASA POWER alone gave indices up to 1.20, which turns a healthy 0.78 into 0.65.
const BAND_RANK = { red: 0, amber: 1, green: 2 };
const bandRank = (pr, month) => (prTooLow(pr) ? -1 : BAND_RANK[prBand(pr, month)]);
export function judgedPr({ pr, expectedKwh, call, month }) {
  if (!Number.isFinite(pr) || !Number.isFinite(expectedKwh)) return err('bad_input', 'Need a numeric PR and expected energy.');
  if (!call || call.uncertain || !Number.isFinite(call.wi) || call.wi <= 0) return { pr, expectedKwh, basis: 'typical' };
  const adjusted = pr / call.wi;
  if (prTooHigh(adjusted) && !prTooHigh(pr)) return { pr, expectedKwh, basis: 'typical', weatherRejected: true, prWeather: adjusted };
  if (call.inferred) {
    if (!(Number.isInteger(month) && month >= 1 && month <= 12)) return err('bad_input', 'An inferred weather call needs the month 1 to 12.');
    if (bandRank(adjusted, month) < bandRank(pr, month)) return { pr, expectedKwh, basis: 'typical', inferredRejected: true, prWeather: adjusted };
  }
  return { pr: adjusted, expectedKwh: expectedKwh * call.wi, basis: 'weather' };
}

// Two bills count as back to back when the second starts within this many days of the first one's end
// (Fred, 30 Sep 2026). Reading dates can shift by a few days; a skipped month cannot.
export const CONSECUTIVE_GAP_DAYS = 7;
export function isConsecutive(prev, next) {
  const t0 = Date.parse(prev?.end), t1 = Date.parse(next?.start);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return false;
  return Math.abs(t1 - t0) / 86400000 <= CONSECUTIVE_GAP_DAYS;
}

// Gaps between bills: oldest first, a gap wherever the next bill starts more than CONSECUTIVE_GAP_DAYS after the
// previous one ends. Bills without both dates are skipped. Returns [{ from, to, days }] (from = previous end,
// to = next start). Red-flag and payback logic do not change across a gap; the UI only says it is there.
export function billGaps(bills) {
  const dated = bills.filter((b) => Number.isFinite(Date.parse(b?.start)) && Number.isFinite(Date.parse(b?.end)))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const gaps = [];
  for (let k = 1; k < dated.length; k++) {
    const days = (Date.parse(dated[k].start) - Date.parse(dated[k - 1].end)) / 86400000;
    if (days > CONSECUTIVE_GAP_DAYS) gaps.push({ from: dated[k - 1].end, to: dated[k].start, days });
  }
  return gaps;
}

// Days two bill periods share. Periods run start (included) to end (excluded), so a bill that starts on the
// previous one's end date shares 0 days.
export function overlapDays(a, b) {
  const s = Math.max(Date.parse(a.start), Date.parse(b.start)), e = Math.min(Date.parse(a.end), Date.parse(b.end));
  if (![s, e].every(Number.isFinite)) return 0;
  return Math.max(Math.round((e - s) / 86400000), 0);
}

// Red is raised only after two consecutive red months (satellite monthly irradiance is +/-5 to 10% at a point).
// bands: chronological array of 'green' | 'amber' | 'red', oldest first, one per consecutive month.
export function redFlag(bands) {
  return bands.length >= 2 && bands[bands.length - 1] === 'red' && bands[bands.length - 2] === 'red';
}

// ---------- F4: weather or system ----------

export const weatherIndex = ({ hActual, hTypical }) =>
  Number.isFinite(hActual) && Number.isFinite(hTypical) && hTypical > 0 && hActual >= 0
    ? hActual / hTypical
    : err('bad_input', 'Need hActual >= 0 and hTypical > 0.');

// dE = E_typ(1 - WI) [weather] + (E_typ x WI - E_inverter) [system]. Positive = shortfall.
export function weatherSplit({ eTypical, wi, eActual }) {
  if (![eTypical, wi, eActual].every(Number.isFinite) || eTypical <= 0 || wi < 0 || eActual < 0) return err('bad_input', 'Need eTypical > 0, wi >= 0, eActual >= 0.');
  const weather = eTypical * (1 - wi), system = eTypical * wi - eActual;
  return { weather, system, total: weather + system };
}

// Climatology window for the weather index. Decided by Fred, 29 Sep 2026, after the Himawari history check
// (docs/NEXT.md task 5): 2020 to 2025 overlaps the spike 2 window and carries less of the satellite series'
// downward drift than 2016 to 2025. The NASA POWER index uses the same window for its own baseline so the
// two indices are comparable.
export const BASELINE_FROM = '2020-01-01';
export const BASELINE_TO = '2025-12-31';
const MIN_BASELINE_DAYS = 100;   // valid days needed in a calendar month over the six years
const MIN_COVERAGE = 0.8;        // share of a bill period that needs valid daily data

// T2 (Fred, 4 Dec 2026): Himawari day totals from hourly data. Since 1 Jan 2026 the satellite's hourly series has null hours
// near sunrise and sunset at some points (Manila worst), and the API's own daily sum is null for the whole day if any hour is,
// so Manila had no satellite month in 2026. Summing the hours here and scaling a day with a few null hours by the typical
// share of daily sun those hours carry gave 10 of 10 months at six cities with no bias on a masked 2020 to 2025 test; linear
// interpolation read about 6% high and is not used (docs/satellite-gap-spike-2026-12-03.md).
//   maxDaylightNulls: a day with more null hours than this between dayFrom and dayTo (local) gets no total.
//   minValidShare: the hours that do have data must carry at least this share of a typical day.
export const HOURLY_FILL = { maxDaylightNulls: 4, minValidShare: 0.7, dayFrom: 6, dayTo: 18 };

// hourly: { 'YYYY-MM-DDTHH:00' (local time): W/m2 hourly mean or null }. Groups into days of 24 values; a missing hour is null.
function hoursByDay(hourly) {
  const days = {};
  for (const [t, v] of Object.entries(hourly)) {
    const h = Number(t.slice(11, 13));
    if (!(h >= 0 && h <= 23)) continue;
    (days[t.slice(0, 10)] ??= Array(24).fill(null))[h] = Number.isFinite(v) ? v : null;
  }
  return days;
}

// Typical share of a day's sun in each hour, for each calendar month: 12 arrays of 24 shares summing to 1, from complete days
// (all 24 hours present) in the 2020 to 2025 baseline. null for a month with no complete day.
export function hourProfile(hourly) {
  const acc = Array.from({ length: 12 }, () => ({ n: 0, h: Array(24).fill(0) }));
  for (const [date, h] of Object.entries(hoursByDay(hourly ?? {}))) {
    if (date < BASELINE_FROM || date > BASELINE_TO || h.some((v) => v === null)) continue;
    const total = h.reduce((a, v) => a + v, 0);
    if (!(total > 0)) continue;
    const a = acc[Number(date.slice(5, 7)) - 1];
    a.n += 1; h.forEach((v, i) => { a.h[i] += v / total; });
  }
  return acc.map((a) => (a.n ? a.h.map((v) => v / a.n) : null));
}

// Day totals in kWh/m2 from hourly W/m2 means: { 'YYYY-MM-DD': kWh/m2 or null }. profile: hourProfile() of the same series.
export function dailyFromHourly(hourly, profile) {
  if (!hourly || typeof hourly !== 'object') return err('bad_input', 'Need hourly irradiance.');
  if (!Array.isArray(profile) || profile.length !== 12) return err('bad_input', 'Need a 12-month hour profile.');
  const { maxDaylightNulls, minValidShare, dayFrom, dayTo } = HOURLY_FILL;
  const out = {};
  for (const [date, h] of Object.entries(hoursByDay(hourly))) {
    const sum = h.reduce((a, v) => a + (v ?? 0), 0) / 1000;   // W/m2 hourly means summed = Wh/m2, then kWh/m2
    const nulls = h.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
    if (!nulls.length) { out[date] = sum; continue; }
    const p = profile[Number(date.slice(5, 7)) - 1];
    const daylight = nulls.filter((i) => i >= dayFrom && i <= dayTo).length;
    const valid = p ? 1 - nulls.reduce((a, i) => a + p[i], 0) : 0;
    out[date] = p && daylight <= maxDaylightNulls && valid >= minValidShare ? sum / valid : null;
  }
  return out;
}

// daily: { 'YYYY-MM-DD': kWh/m2/day or null }. Returns 12 monthly mean GHI values over the baseline window,
// or an error object if any month has too few valid days.
export function weatherBaseline(daily) {
  const sum = Array(12).fill(0), n = Array(12).fill(0);
  for (const [date, v] of Object.entries(daily ?? {})) {
    if (date < BASELINE_FROM || date > BASELINE_TO || !Number.isFinite(v)) continue;
    const m = Number(date.slice(5, 7)) - 1;
    sum[m] += v; n[m] += 1;
  }
  if (n.some((k) => k < MIN_BASELINE_DAYS)) return err('no_baseline', 'Not enough history to build a typical month from this source.');
  return sum.map((t, m) => t / n[m]);
}

// Weather index for one bill period from one source: mean actual daily GHI over the days that have data,
// divided by the baseline for the same days. Returns { wi, days, validDays }, or null when fewer than 80% of the
// period's days have data (the caller treats that source as missing).
// Approximation: the index is on GHI and is applied to POA. Actual diffuse is not available per period.
export function weatherIndexPeriod({ daily, baseline, start, end }) {
  const t0 = Date.parse(start), t1 = Date.parse(end);
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) return err('bad_period', 'Need a valid start and end date.');
  if (!Array.isArray(baseline) || baseline.length !== 12) return err('no_baseline', 'Need a 12-month baseline.');
  const days = Math.round((t1 - t0) / 86400000);
  let actual = 0, base = 0, validDays = 0;
  for (let k = 0; k < days; k++) {
    const date = new Date(t0 + k * 86400000).toISOString().slice(0, 10);
    const v = daily?.[date];
    if (!Number.isFinite(v)) continue;
    actual += v; base += baseline[Number(date.slice(5, 7)) - 1]; validDays += 1;
  }
  if (validDays < days * MIN_COVERAGE) return null;
  return { wi: actual / base, days, validDays };
}

// Combines the two weather indices (Himawari ratio, NASA POWER ratio). Pass null for a source with no data.
//  both: wi is the mean; uncertain if they are more than 5 points apart.
//  one:  wi is that source alone, inferred = true (nothing to cross-check it against).
//  none: returns null (typical-year only).
export function weatherCall(wiSatellite, wiNasa) {
  const has = (v) => v !== null && v !== undefined;
  if ((has(wiSatellite) && !Number.isFinite(wiSatellite)) || (has(wiNasa) && !Number.isFinite(wiNasa))) return err('bad_input', 'Weather indices must be numbers or null.');
  if (has(wiSatellite) && has(wiNasa)) return { wi: (wiSatellite + wiNasa) / 2, uncertain: Math.abs(wiSatellite - wiNasa) > 0.05, source: 'both', inferred: false };
  if (has(wiSatellite)) return { wi: wiSatellite, uncertain: false, source: 'satellite', inferred: true };
  if (has(wiNasa)) return { wi: wiNasa, uncertain: false, source: 'nasa', inferred: true };
  return null;
}

// ---------- F5: energy split ----------

// G = inverter kWh (PV yield for hybrids), X = exported kWh, I = imported kWh, all for the same period.
// S = G - X (used in the house), L = I + S (household load), ratio = S / G.
// Hybrids pass C (battery charge) and D (battery discharge): S = G - X - C + D, so battery losses are not counted
// as solar used, and L = I + S matches hybridBalance (F9). Without this, savings overstate by (C - D) x r_import.
export function energySplit({ g, x, i, c, d }) {
  if (![g, x, i].every(Number.isFinite) || g < 0 || x < 0 || i < 0) return err('bad_input', 'Need G, X and I as numbers >= 0.');
  const battery = c !== undefined || d !== undefined;
  if (battery && (![c, d].every(Number.isFinite) || c < 0 || d < 0)) return err('bad_input', 'Need battery charge and discharge as numbers >= 0.');
  // On-grid only: a hybrid can export battery energy, so export above PV yield is fine while S stays >= 0 (audit M-9).
  if (!battery && g - x < 0) return err('period_misalignment', 'Exported kWh is more than generated kWh. The inverter and bill periods probably do not line up.');
  const s = battery ? g - x - c + d : g - x;
  if (s < 0) return err('period_misalignment', 'Solar used in the house works out below zero. Check that the battery numbers cover the same dates as the bill.');
  return { selfConsumed: s, load: i + s, selfConsumptionRatio: g > 0 ? s / g : null };
}

// ---------- F6, F7: money ----------

// Bills show charges either as peso amounts or as peso rates per kWh (owner feedback, 4 Oct 2026: some utilities
// print only the amounts). Both turn into the generation charge per kWh and the variable charges in pesos, using the
// imported kWh I: the generation and variable lines are billed on the kWh bought. NaN where a number is missing.
export function billCharges({ unit, i, genRate, genAmount, varRate, varCharges }) {
  if (unit === 'rate') return { genRate, varCharges: Number.isFinite(i) && i >= 0 ? varRate * i : NaN };
  return { genRate: Number.isFinite(i) && i > 0 ? genAmount / i : NaN, varCharges };
}

// r_import = the bill's variable charges / I. r_export = the generation charge on the bill (per kWh).
export function importRate({ variableCharges, i }) {
  if (![variableCharges, i].every(Number.isFinite) || variableCharges < 0 || i <= 0) return err('bad_input', 'Need variable charges >= 0 and imported kWh > 0.');
  return variableCharges / i;
}

// Savings = S x r_import + the export credit that was applied to this bill (creditChain below). Summing `applied` over
// bills counts each peso of credit once, in the bill that used it.
export function savings({ s, rImport, creditApplied }) {
  if (![s, rImport, creditApplied].every(Number.isFinite) || s < 0 || creditApplied < 0) return err('bad_input', 'Need S >= 0, a numeric rate and a credit applied >= 0.');
  return s * rImport + creditApplied;
}

// Export credit carry-over, bill by bill (A1, Fred, 3 Dec 2026).
// Carry-over: ERC Resolution No. 15, Series of 2025 (27 Aug 2025), Sec. 18 and amended Net-Metering Agreement Sec. 7:
// the net amount = subtotal for import energy - subtotal for export energy - peso amount credited in the previous
// month. If negative, the DU credits it to the next bill, and net-metering credits "shall be banked, rolled-over and
// credited" against current and later billing periods. Meralco net-metering FAQ Q12 (read 3 Dec 2026): unused credits
// are banked and carried forward while the account and agreement stay eligible. They are bill credits, not cash.
// Cap: Res. 15 nets credit against the bill's import energy subtotal. SCND uses the owner's variable charges as a stand-in.
//
// rows: bills oldest first, { start, end, earned, cap, ownerCarryIn }
//   earned        credit from this bill's export, pesos (X x r_export, or the credit the bill printed)
//   cap           the bill's variable charges, pesos (the most credit this bill can take off)
//   ownerCarryIn  "credit carried from last bill" if the owner typed it, else NaN
// A row without finite earned and cap is not usable: it breaks the chain, and the next bill's carry-in is unknown.
// Returns one entry per row: { valid, earned, carriedIn, available, applied, carriedOut, carryUnknown, mismatch }
//   carryUnknown  true when the carry-in is not known: no consecutive earlier bill to take it from and nothing typed
//                 (never for the first row, which has no earlier bill to expect)
//   mismatch      { entered, expected } when the owner typed a carry-in that differs from the one worked out from the
//                 earlier bill by more than ROUND_PHP + CREDIT_MISMATCH_PCT, else null
// An owner-entered carry-in overrides the worked-out one.
export const CREDIT_MISMATCH_PCT = 0.02;
export function creditChain(rows) {
  const out = [];
  rows.forEach((r, k) => {
    const prev = k > 0 ? out[k - 1] : null;
    if (![r.earned, r.cap].every(Number.isFinite) || r.earned < 0 || r.cap < 0) { out.push({ valid: false, carriedOut: NaN }); return; }
    const entered = Number.isFinite(r.ownerCarryIn) && r.ownerCarryIn >= 0 ? r.ownerCarryIn : null;
    const worked = prev && prev.valid && isConsecutive(rows[k - 1], r) ? prev.carriedOut : null;
    const carriedIn = entered ?? worked ?? 0;
    const available = r.earned + carriedIn, applied = Math.min(available, r.cap);
    const mismatch = entered !== null && worked !== null && Math.abs(entered - worked) > ROUND_PHP + CREDIT_MISMATCH_PCT * worked ? { entered, expected: worked } : null;
    out.push({ valid: true, earned: r.earned, carriedIn, available, applied, carriedOut: available - applied, carryUnknown: k > 0 && entered === null && worked === null, mismatch });
  });
  return out;
}

// Export credit for one bill (A2, Fred, 3 Dec 2026). The bill may print the credit as its own negative line. When the owner
// types it, that amount is the credit (the utility's own figure); otherwise it is X x the export credit rate.
// Meralco says exports earn the monthly blended generation cost (net-metering FAQ Q11, read 3 Dec 2026) and prints an
// export credit rate on its net-metering bill, so the printed figure can differ from X x the generation charge.
// printed: the credit as a positive peso amount, or NaN when the owner did not enter it.
// Returns { earned, worked, mismatch }: mismatch is { printed, worked, rate, x } when the printed amount differs from
// X x rate by more than ROUND_PHP + CREDIT_MISMATCH_PCT, else null.
export function exportCredit({ x, rExport, printed }) {
  if (![x, rExport].every(Number.isFinite) || x < 0 || rExport < 0) return err('bad_input', 'Need kWh sent and an export credit rate as numbers >= 0.');
  const worked = x * rExport;
  if (!Number.isFinite(printed) || printed < 0) return { earned: worked, worked, mismatch: null };
  const mismatch = Math.abs(printed - worked) > ROUND_PHP + CREDIT_MISMATCH_PCT * worked ? { printed, worked, rate: rExport, x } : null;
  return { earned: printed, worked, mismatch };
}

// ---------- F2: bill decoder ----------

// Walks one net-metered bill from the user's own numbers. Returns the amounts the UI narrates:
//   rImport       average buying rate, variable charges / imported kWh
//   exportCredit  X x generation charge
//   afterCredit   variable charges minus credit, floored at 0
//   other         total minus afterCredit: fixed charges, taxes and anything not in "variable charges"
//   coverage      share of variable charges the credit offsets (null if variable charges are 0)
//   exportGap     rImport - genRate: what a kWh used at home earns over a kWh exported
//   excess        credit above the variable charges (0 unless credit_exceeds_variable); banked for the next bill
//   noFixed       true when the total equals what is left after the credit (within rounding): nothing is left for
//                 fixed charges, which usually means they were included in the variable charges entered
// Bills print to the centavo but owners round, so totals within ROUND_PHP of the worked-out figure count as matching.
// Claims behind it (docs/SPEC.md, sources dated 29 Sep 2026: Lakasolar "rebate vs net metering",
// SolarPro Install "reading the net-metered Meralco bill"): exports are credited at the generation
// charge, not the retail rate; fixed charges do not shrink with solar, so the bill stays above zero.
// A credit larger than the variable charges is banked and taken off the next bill (ERC Res. 15, s. 2025, see creditChain).
// creditIn: credit carried in from the last bill, pesos (0 when none). It is taken off with this bill's own export credit.
export const ROUND_PHP = 0.5;
export function billDecode({ importKwh, exportKwh, genRate, varCharges, total, creditIn = 0, creditPrinted = NaN }) {
  if (![importKwh, exportKwh, genRate, varCharges, total].every(Number.isFinite) || [importKwh, exportKwh, genRate, varCharges, total].some((v) => v < 0)) {
    return err('bad_input', 'Need import kWh, export kWh, generation charge, variable charges and total as numbers >= 0.');
  }
  if (!Number.isFinite(creditIn) || creditIn < 0) return err('bad_input', 'Credit carried in must be a number >= 0.');
  if (importKwh <= 0) return err('bad_input', 'Imported kWh must be above zero to work out your buying rate.');
  const rImport = varCharges / importKwh;
  // The credit the bill printed, when the owner typed it, is the one that was applied (A2).
  const exportCredit = Number.isFinite(creditPrinted) && creditPrinted >= 0 ? creditPrinted : exportKwh * genRate;
  const raw = varCharges - exportCredit - creditIn;
  const afterCredit = Math.max(raw, 0);
  const other = total - afterCredit;
  const flags = [];
  if (genRate > rImport) flags.push('gen_above_buy');
  if (raw < 0) flags.push('credit_exceeds_variable');
  if (other < -ROUND_PHP) flags.push('total_below_charges');
  return { rImport, exportCredit, creditIn, afterCredit, other, excess: Math.max(-raw, 0), noFixed: Math.abs(other) <= ROUND_PHP,
    coverage: varCharges > 0 ? exportCredit / varCharges : null, exportGap: rImport - genRate, flags };
}

// Payback tracker (F6). The installer's promise is a straight line: cost spread evenly over the promised years.
// promisedSavings: what would have been saved after `days` at that pace.
export function promisedSavings({ cost, years, days }) {
  if (![cost, years, days].every(Number.isFinite) || cost <= 0 || years <= 0 || days < 0) return err('bad_input', 'Need cost and years above zero and days >= 0.');
  return (cost / (years * 365.25)) * days;
}

// Years to pay the system back if savings keep coming at the average daily rate so far.
// A straight-line guess from bills that may cover only some seasons, so callers should say so.
export function paybackYearsAtPace({ cost, saved, days }) {
  if (![cost, saved, days].every(Number.isFinite) || cost <= 0 || days <= 0) return err('bad_input', 'Need cost and days above zero.');
  if (saved <= 0) return err('no_savings', 'No savings yet, so there is no pace to project.');
  return cost / ((saved / days) * 365.25);
}

// Each kWh moved from night to midday is worth r_import - r_export.
export function loadShiftValue({ rImport, rExport }) {
  return Number.isFinite(rImport) && Number.isFinite(rExport) ? rImport - rExport : err('bad_input', 'Need numeric rates.');
}

// ---------- F8: degradation ----------

// records: [{ year, month, pr, days?, source? }] where pr is weather-normalised (computed on actual-month POA).
// Averages the year-over-year loss for each calendar month that has a twin 12 months earlier.
// Returns null until the records span 13 months. warrantyPctPerYear is optional.
// Ticket #45 (Fred, 14 Nov 2026):
//  - Records in the same month (28-day cycles, a short bill after a meter change) are averaged, weighted by days, instead
//    of the later one silently replacing the earlier.
//  - A pair counts only when both months came from the same weather source ('both' = cross-checked, or one source
//    alone), so a switch between sources is not read as degradation. A month that mixes sources pairs with nothing.
//    Records without a source pair freely.
//  - minLossPct and maxLossPct give the spread of the pair losses: one month's sun data carries 5 to 10% noise.
export function degradation(records, warrantyPctPerYear) {
  if (!Array.isArray(records) || records.some((r) => !Number.isFinite(r.pr) || r.pr <= 0)) return err('bad_input', 'Need records with pr > 0.');
  const idx = (r) => r.year * 12 + (r.month - 1);
  const byIdx = new Map();
  for (const r of records) {
    const w = Number.isFinite(r.days) && r.days > 0 ? r.days : 1, k = idx(r), m = byIdx.get(k);
    if (!m) byIdx.set(k, { sum: r.pr * w, w, source: r.source });
    else { m.sum += r.pr * w; m.w += w; if (m.source !== r.source) m.source = 'mixed'; }
  }
  const keys = [...byIdx.keys()];
  if (keys.length === 0 || Math.max(...keys) - Math.min(...keys) < 12) return null;
  const losses = [];
  for (const [k, m] of byIdx) {
    const prev = byIdx.get(k - 12);
    if (!prev || m.source === 'mixed' || prev.source !== m.source) continue;
    losses.push((1 - m.sum / m.w / (prev.sum / prev.w)) * 100);
  }
  if (losses.length === 0) return null;
  const annualLossPct = losses.reduce((s, v) => s + v, 0) / losses.length;
  return { annualLossPct, pairs: losses.length, minLossPct: Math.min(...losses), maxLossPct: Math.max(...losses),
    exceedsWarranty: Number.isFinite(warrantyPctPerYear) ? annualLossPct > warrantyPctPerYear : null };
}

// ---------- F9: hybrid balance ----------

// L = I + G_pv - X - C + D. Apparent round-trip efficiency = D / C.
// Grid charging flag: battery charge C is more than the PV that was not exported (G_pv - X), so some of it
// must have come from the grid. This is a lower bound: charging that mixes grid and PV is not caught.
export function hybridBalance({ i, gPv, x, c, d }) {
  if (![i, gPv, x, c, d].every(Number.isFinite) || [i, gPv, x, c, d].some((v) => v < 0)) return err('bad_input', 'Need I, G_pv, X, C and D as numbers >= 0.');
  const load = i + gPv - x - c + d;
  if (load < 0) return err('period_misalignment', 'Implied household load is negative. Check that all numbers cover the same period.');
  return { load, roundTripEfficiency: c > 0 ? d / c : null, flags: c > gPv - x ? ['grid_charging'] : [] };
}

// Sustained drop in round-trip efficiency against the owner's own first bills (docs/SPEC.md F9).
// Threshold decided by Fred, 29 Sep 2026: flag when the latest 2 bills are both 5 or more percentage points
// below the average of the first 3 bills. Tunable: change here only.
export const RTE_DROP_POINTS = 0.05;
export const RTE_BASELINE_BILLS = 3;
export const RTE_RUN = 2;

// efficiencies: round-trip efficiency per bill as fractions, oldest first, null where a bill has none.
// Returns null until there are baseline + run valid values (5), else { baseline, latest, dropPoints, flagged }.
// dropPoints is in fractions of 1 (0.07 = 7 points) and is baseline minus the mean of the latest 2 bills.
export function efficiencyDrop(efficiencies) {
  if (!Array.isArray(efficiencies)) return err('bad_input', 'Need a list of efficiencies.');
  const vals = efficiencies.filter((v) => Number.isFinite(v));
  if (vals.length < RTE_BASELINE_BILLS + RTE_RUN) return null;
  const baseline = vals.slice(0, RTE_BASELINE_BILLS).reduce((a, v) => a + v, 0) / RTE_BASELINE_BILLS;
  const recent = vals.slice(-RTE_RUN);
  const latest = recent.reduce((a, v) => a + v, 0) / RTE_RUN;
  const flagged = recent.every((v) => baseline - v >= RTE_DROP_POINTS - 1e-9);
  return { baseline, latest, dropPoints: baseline - latest, flagged };
}

// Battery value = D x (r_import - r_export): what each stored kWh earns over exporting it.
export function batteryValue({ d, rImport, rExport }) {
  return Number.isFinite(d) && d >= 0 && Number.isFinite(rImport) && Number.isFinite(rExport) ? d * (rImport - rExport) : err('bad_input', 'Need D >= 0 and numeric rates.');
}

// Compares the load implied by the balance above with the home load the owner's app reports (needs a CT meter).
// Shows the gap; it does not judge it, because no tolerance has been agreed.
export function loadCheck({ implied, app }) {
  if (!Number.isFinite(implied) || !Number.isFinite(app) || app <= 0) return err('bad_input', 'Need the implied load and an app load above zero.');
  return { gapKwh: implied - app, gapPct: (implied / app - 1) * 100 };
}

// ---------- Sanity flags ----------

export const CLIPPING_DC_AC = 1.3;

// Returns an array of flag ids: 'clipping', 'no_export_after_activation', 'outage'.
// (S < 0 is not a flag: energySplit returns a period_misalignment error.)
export function sanityFlags({ kWp, acKw, exportKwh, netMeteringActive, outageHours }) {
  const flags = [];
  if (Number.isFinite(kWp) && Number.isFinite(acKw) && acKw > 0 && kWp / acKw > CLIPPING_DC_AC) flags.push('clipping');
  if (netMeteringActive === true && exportKwh === 0) flags.push('no_export_after_activation');
  if (Number.isFinite(outageHours) && outageHours > 0) flags.push('outage');
  return flags;
}

// ---------- Soft sanity warnings at entry (B3) ----------

// Soft display checks, set by Fred, 3 Dec 2026. They only draw an amber line under a field after the owner finishes
// typing; they never block, change a result, or decide a PR band. Not thresholds in the pass/fail sense.
export const WARN_SOLAR_MAX_KWH_PER_KWP_DAY = 6;   // more than this many kWh per kWp per day is more than panels make
export const WARN_SOLAR_MIN_KWH_PER_KWP_DAY = 1;   // less than this is low for a working system
export const WARN_RATE_MIN_PHP = 4, WARN_RATE_MAX_PHP = 15;          // export credit rate or generation charge, pesos per kWh
export const WARN_VAR_PER_KWH_MIN_PHP = 6, WARN_VAR_PER_KWH_MAX_PHP = 20;   // variable charges divided by kWh bought

// Returns the warnings that apply, each { id, ...numbers the copy needs }. Any input that is not a finite number is skipped.
//   days: length of the billing period; solarKwh: from the inverter app; exportKwh: kWh sent; hybrid: skips the
//   "sent more than the panels made" check, because a battery can export stored energy; exportRate: peso per kWh;
//   importKwh and varCharges: kWh bought and the variable charges in pesos.
export function entryWarnings({ kWp, days, solarKwh, exportKwh, hybrid, exportRate, importKwh, varCharges }) {
  const out = [], ok = (...v) => v.every(Number.isFinite);
  if (ok(kWp, days, solarKwh) && kWp > 0 && days > 0) {
    if (solarKwh > WARN_SOLAR_MAX_KWH_PER_KWP_DAY * kWp * days) out.push({ id: 'solar_high', days });
    else if (solarKwh > 0 && solarKwh < WARN_SOLAR_MIN_KWH_PER_KWP_DAY * kWp * days) out.push({ id: 'solar_low', days });
  }
  if (!hybrid && ok(solarKwh, exportKwh) && exportKwh > solarKwh) out.push({ id: 'export_above_solar' });
  if (ok(exportRate) && exportRate > 0 && (exportRate < WARN_RATE_MIN_PHP || exportRate > WARN_RATE_MAX_PHP)) out.push({ id: 'rate_unusual', rate: exportRate });
  if (ok(importKwh, varCharges) && importKwh > 0 && varCharges > 0) {
    const r = varCharges / importKwh;
    if (r < WARN_VAR_PER_KWH_MIN_PHP || r > WARN_VAR_PER_KWH_MAX_PHP) out.push({ id: 'var_rate_unusual', rate: r });
  }
  return out;
}

// ---------- The expectation gap (C) ----------

// Self-use nudge (C3, Fred, 3 Dec 2026): when more than this share of the solar kWh went to the grid, moving use into the
// daytime is worth r_import - r_export per kWh moved. No appliance numbers are invented.
export const SELF_USE_NUDGE_EXPORT_SHARE = 0.40;
export function selfUseNudge({ g, x, rImport, rExport }) {
  if (![g, x, rImport, rExport].every(Number.isFinite) || g <= 0 || x < 0) return null;
  const shift = rImport - rExport;
  return x / g > SELF_USE_NUDGE_EXPORT_SHARE && shift > 0 ? { exportShare: x / g, shift } : null;
}

// App vs bill (C4, Fred, 3 Dec 2026): the inverter app's export and the bill's export are read by different meters and
// rarely match. When they differ by more than this share of the bill's figure, the app-vs-bill guide is linked.
export const APP_BILL_GAP_SHARE = 0.10;
export function appBillGap({ appKwh, billKwh }) {
  if (![appKwh, billKwh].every(Number.isFinite) || appKwh < 0 || billKwh <= 0) return null;
  const gap = (appKwh - billKwh) / billKwh;
  return Math.abs(gap) > APP_BILL_GAP_SHARE ? { appKwh, billKwh, gapPct: gap * 100 } : null;
}

// Which of three figures moved most since the last bill (C1): the buying rate, the export credit rate, or the part of the
// bill that does not change with solar ("other"). Relative change, so pesos and pesos per kWh compare. Each is
// { rImport, rExport, other }. Returns { key, from, to } or null when there is nothing to compare or none moved by 0.5%.
export function whatMoved(now, before) {
  if (!now || !before) return null;
  let best = null;
  for (const key of ['rImport', 'rExport', 'other']) {
    const a = before[key], b = now[key];
    if (![a, b].every(Number.isFinite) || a <= 0) continue;
    const change = Math.abs(b / a - 1);
    if (change >= 0.005 && (!best || change > best.change)) best = { key, from: a, to: b, change };
  }
  return best ? { key: best.key, from: best.from, to: best.to } : null;
}
