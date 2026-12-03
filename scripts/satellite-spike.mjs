// Spike for NEXT.md task 24, T2 (Fred, 3 Dec 2026): why does the Open-Meteo satellite daily series have gaps,
// and does any other Open-Meteo satellite product or request shape cover more months?
// LOCAL ONLY. Not run by the site or by CI. No app change. Output is raw JSON for docs/satellite-gap-spike-2026-12-03.md.
// Usage: NODE_USE_ENV_PROXY=1 node scripts/satellite-spike.mjs > spike.json   (progress goes to stderr)
// Only fixed public city points (public/js/cities.js) are sent. Requests run one at a time.
import { CITIES } from '../public/js/cities.js';
import { fetchNasa } from '../public/js/weather.js';
import { weatherBaseline, BASELINE_FROM } from '../public/js/calc.js';

const SIX = ['Laoag', 'Manila', 'Cebu', 'Davao', 'Iloilo', 'Baguio'].map((n) => CITIES.find((c) => c.name === n));
const END = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
const MONTHS = Array.from({ length: 10 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);   // Jan to Oct 2026
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.error(...a);

async function get(params, tries = 4) {
  const url = 'https://satellite-api.open-meteo.com/v1/archive?' + new URLSearchParams(params);
  for (let k = 1; k <= tries; k++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (r.ok) return await r.json();
      if (r.status === 429) { await sleep(20000 * k); continue; }
      return { error: `HTTP ${r.status} ${(await r.text()).slice(0, 160)}` };
    } catch (e) { await sleep(3000 * k); }
  }
  return { error: 'unreachable' };
}

// Daily series straight from the API's own daily sum (what the app does today). MJ/m2 to kWh/m2.
async function dailyApi(c, model) {
  const j = await get({ latitude: c.lat, longitude: c.lon, start_date: BASELINE_FROM, end_date: END, daily: 'shortwave_radiation_sum', models: model, timezone: 'Asia/Manila' });
  if (j.error || !j.daily) return { error: j.error ?? 'no daily' };
  const out = {};
  j.daily.time.forEach((d, i) => { const v = j.daily.shortwave_radiation_sum[i]; out[d] = Number.isFinite(v) ? v / 3.6 : null; });
  return { daily: out };
}

// Hourly series, W/m2, one year per request so no response is huge. Returns { 'YYYY-MM-DDTHH:00': W/m2 | null }.
async function hourlyApi(c, model) {
  const out = {};
  for (let y = 2020; y <= 2026; y++) {
    const end = y === 2026 ? END : `${y}-12-31`;
    const j = await get({ latitude: c.lat, longitude: c.lon, start_date: `${y}-01-01`, end_date: end, hourly: 'shortwave_radiation', models: model, timezone: 'Asia/Manila' });
    if (j.error || !j.hourly) return { error: j.error ?? 'no hourly' };
    j.hourly.time.forEach((t, i) => { out[t] = Number.isFinite(j.hourly.shortwave_radiation[i]) ? j.hourly.shortwave_radiation[i] : null; });
    await sleep(800);
  }
  return { hourly: out };
}

// Hours with sun up in the Philippines: anything 06:00 to 18:00 local is daylight all year (sunrise about 05:20 to 06:40).
// A hour is "gappy" if it is null inside 06 to 18. Hours 05 and 19 are often null and are ignored in the gap count.
const hourOf = (t) => Number(t.slice(11, 13));

// Daily sum from hourly (Wh/m2 per hour mean power) with null hours filled by linear interpolation between the
// nearest valid hours of the same day, edges filled with 0 (sun at the horizon). A day is kept if at most maxFill
// daylight hours (06 to 18) had to be filled. Returns kWh/m2.
function dailyFromHourly(hourly, maxFill) {
  const byDay = {};
  for (const [t, v] of Object.entries(hourly)) (byDay[t.slice(0, 10)] ??= Array(24).fill(undefined))[hourOf(t)] = v;
  const out = {}, stat = { days: 0, apiNullDays: 0, keptFilled: 0, dropped: 0 };
  for (const [d, h] of Object.entries(byDay)) {
    stat.days += 1;
    const anyNull = h.some((v) => v === null);
    if (anyNull) stat.apiNullDays += 1;
    const filled = h.slice();
    let nFill = 0;
    for (let i = 0; i < 24; i++) {
      if (filled[i] !== null) continue;
      let a = i - 1; while (a >= 0 && h[a] === null) a--;
      let b = i + 1; while (b < 24 && h[b] === null) b++;
      const va = a >= 0 ? h[a] : 0, vb = b < 24 ? h[b] : 0;
      filled[i] = va + (vb - va) * (i - a) / (b - a);
      if (i >= 6 && i <= 18) nFill += 1;
    }
    if (nFill > maxFill) { out[d] = null; stat.dropped += 1; continue; }
    if (anyNull) stat.keptFilled += 1;
    out[d] = filled.reduce((s, v) => s + v, 0) / 1000;   // W/m2 hourly means to kWh/m2
  }
  return { daily: out, stat };
}

// Share fill: scale the valid hours up by the typical share of daily energy that sits in the missing hours (this city,
// this calendar month, from complete days 2020 to 2025). No interpolation, so no curve-shape bias. A day is kept if at most
// maxFill daylight hours (06 to 18) are null and the valid hours carry at least 70% of the typical day.
function buildProfile(hourly) {
  const byDay = {};
  for (const [t, v] of Object.entries(hourly)) if (t < '2026') (byDay[t.slice(0, 10)] ??= Array(24).fill(undefined))[hourOf(t)] = v;
  const acc = Array.from({ length: 12 }, () => ({ n: 0, h: Array(24).fill(0) }));
  for (const [d, h] of Object.entries(byDay)) {
    if (h.some((v) => v === null || v === undefined)) continue;
    const tot = h.reduce((a, v) => a + v, 0);
    if (tot <= 0) continue;
    const a = acc[Number(d.slice(5, 7)) - 1]; a.n += 1; h.forEach((v, i) => { a.h[i] += v / tot; });
  }
  return acc.map((a) => a.h.map((v) => v / a.n));
}
function dailyFromHourlyShare(hourly, profile, maxFill, from = '2020', to = '9999') {
  const byDay = {};
  for (const [t, v] of Object.entries(hourly)) if (t >= from && t < to) (byDay[t.slice(0, 10)] ??= Array(24).fill(undefined))[hourOf(t)] = v;
  const out = {}, stat = { days: 0, apiNullDays: 0, keptFilled: 0, dropped: 0 };
  for (const [d, h] of Object.entries(byDay)) {
    stat.days += 1;
    const nulls = h.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
    if (nulls.length) stat.apiNullDays += 1;
    const sh = profile[Number(d.slice(5, 7)) - 1];
    const missing = nulls.reduce((a, i) => a + sh[i], 0);
    const nDay = nulls.filter((i) => i >= 6 && i <= 18).length;
    if (nDay > maxFill || 1 - missing < 0.7) { out[d] = null; stat.dropped += 1; continue; }
    if (nulls.length) stat.keptFilled += 1;
    out[d] = h.reduce((a, v) => a + (v ?? 0), 0) / 1000 / (1 - missing);
  }
  return { daily: out, stat };
}

const monthRows = (daily, base, nasa) => MONTHS.map((m) => {
  const days = Object.keys(daily).filter((d) => d.startsWith(m));
  const ok = days.filter((d) => Number.isFinite(daily[d]));
  const mi = Number(m.slice(5, 7)) - 1;
  const mean = ok.length ? ok.reduce((s, d) => s + daily[d], 0) / ok.length : null;
  // Index on the days that have data, against the baseline for the same month. Same maths as weatherIndexPeriod.
  const wi = mean !== null && base ? mean / base[mi] : null;
  const nasaOk = days.filter((d) => Number.isFinite(nasa[d]));
  const nasaMean = nasaOk.length ? nasaOk.reduce((s, d) => s + nasa[d], 0) / nasaOk.length : null;
  return { month: m, days: days.length, share: days.length ? +(ok.length / days.length).toFixed(2) : 0, wi: wi === null ? null : +wi.toFixed(3), nasaWi: nasaMean === null ? null : null, nasaMean, mean };
});

const result = { run: new Date().toISOString().slice(0, 10), end: END, cities: {} };
for (const c of SIX) {
  log('==', c.name);
  const nasa = await fetchNasa(c.lat, c.lon, { timeoutMs: 90000 }).catch((e) => { log('NASA failed', e.message); return {}; });
  const nasaBase = weatherBaseline(nasa);
  const nasaWi = Object.fromEntries(MONTHS.map((m) => {
    const ds = Object.keys(nasa).filter((d) => d.startsWith(m) && Number.isFinite(nasa[d]));
    return [m, ds.length && Array.isArray(nasaBase) ? +(ds.reduce((s, d) => s + nasa[d], 0) / ds.length / nasaBase[Number(m.slice(5)) - 1]).toFixed(3) : null];
  }));
  const row = { nasaWi, variants: {} };
  const add = (name, daily, extra = {}) => {
    const base = weatherBaseline(daily);
    const months = monthRows(daily, Array.isArray(base) ? base : null, nasa).map(({ month, days, share, wi }) => ({ month, share, wi, nasaWi: nasaWi[month] }));
    row.variants[name] = { baseline: Array.isArray(base) ? base.map((v) => +v.toFixed(3)) : 'none', months, ...extra };
  };
  for (const model of ['satellite_radiation_seamless', 'jma_jaxa_himawari']) {
    const r = await dailyApi(c, model);
    log(' daily', model, r.error ?? 'ok');
    if (r.daily) add('daily:' + model, r.daily); else row.variants['daily:' + model] = { error: r.error };
    await sleep(800);
  }
  const hr = await hourlyApi(c, 'satellite_radiation_seamless');
  log(' hourly', hr.error ?? 'ok');
  if (hr.hourly) {
    // Where do the nulls fall? Count by local hour across all years.
    const nullByHour = Array(24).fill(0), total = Array(24).fill(0);
    for (const [t, v] of Object.entries(hr.hourly)) { total[hourOf(t)] += 1; if (v === null) nullByHour[hourOf(t)] += 1; }
    row.nullShareByHour = nullByHour.map((n, h) => +(n / total[h]).toFixed(3));
    // Mask test: 2020 to 2025 is complete. Blank the daylight hours the 2026 data loses (06, 07, 18, 19), fill them, and
    // compare each day's sum with the true sum. Error is in kWh/m2 and as a share of the true day.
    {
      const full = {}, masked = {};
      for (const [t, v] of Object.entries(hr.hourly)) {
        if (t < '2020' || t >= '2026' || v === null) continue;
        full[t] = v; masked[t] = [6, 7, 18, 19].includes(hourOf(t)) ? null : v;
      }
      const truth = dailyFromHourly(full, 24).daily, est = dailyFromHourly(masked, 24).daily;
      const err = Object.keys(truth).filter((d) => Number.isFinite(truth[d]) && truth[d] > 0.5).map((d) => (est[d] - truth[d]) / truth[d]);
      const abs = err.map(Math.abs).sort((a, b) => a - b);
      row.maskTest = { days: err.length, meanBiasPct: +(100 * err.reduce((s, x) => s + x, 0) / err.length).toFixed(2), medianAbsPct: +(100 * abs[Math.floor(abs.length / 2)]).toFixed(2), p95AbsPct: +(100 * abs[Math.floor(abs.length * 0.95)]).toFixed(2) };
      // Same on a monthly mean: the quantity the weather index uses.
      const mm = {}; for (const d of Object.keys(truth)) { if (!Number.isFinite(truth[d])) continue; const k = d.slice(0, 7); (mm[k] ??= { t: 0, e: 0, n: 0 }); mm[k].t += truth[d]; mm[k].e += est[d]; mm[k].n += 1; }
      const me = Object.values(mm).map((o) => 100 * (o.e - o.t) / o.t);
      row.maskTest.monthMeanBiasPct = +(me.reduce((s, x) => s + x, 0) / me.length).toFixed(2);
      row.maskTest.monthMaxAbsPct = +Math.max(...me.map(Math.abs)).toFixed(2);
      // Share fill on the same masked data. The profile comes from the whole of 2020 to 2025, so this is in-sample for the
      // profile (it only holds typical hour shares, not the days' own values).
      const prof = buildProfile(hr.hourly);
      const est2 = dailyFromHourlyShare(masked, prof, 24).daily;
      const err2 = Object.keys(truth).filter((d) => Number.isFinite(truth[d]) && truth[d] > 0.5).map((d) => (est2[d] - truth[d]) / truth[d]);
      const abs2 = err2.map(Math.abs).sort((a, b) => a - b);
      const mm2 = {}; for (const d of Object.keys(truth)) { if (!Number.isFinite(truth[d])) continue; const k = d.slice(0, 7); (mm2[k] ??= { t: 0, e: 0 }); mm2[k].t += truth[d]; mm2[k].e += est2[d]; }
      const me2 = Object.values(mm2).map((o) => 100 * (o.e - o.t) / o.t);
      row.maskTestShare = { meanBiasPct: +(100 * err2.reduce((s, x) => s + x, 0) / err2.length).toFixed(2), medianAbsPct: +(100 * abs2[Math.floor(abs2.length / 2)]).toFixed(2), p95AbsPct: +(100 * abs2[Math.floor(abs2.length * 0.95)]).toFixed(2), monthMeanBiasPct: +(me2.reduce((s, x) => s + x, 0) / me2.length).toFixed(2), monthMaxAbsPct: +Math.max(...me2.map(Math.abs)).toFixed(2) };
    }
    for (const maxFill of [0, 2, 4]) {
      const { daily, stat } = dailyFromHourly(hr.hourly, maxFill);
      add(`hourly-fill<=${maxFill}`, daily, { stat });
    }
    const prof = buildProfile(hr.hourly);
    for (const maxFill of [2, 4]) {
      const { daily, stat } = dailyFromHourlyShare(hr.hourly, prof, maxFill);
      add(`hourly-share<=${maxFill}`, daily, { stat });
    }
  } else row.variants.hourly = { error: hr.error };
  result.cities[c.name] = row;
}
console.log(JSON.stringify(result));
