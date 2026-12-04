// Pure helpers for scripts/apply-gsa.mjs: measure where the NASA POWER sun grid's monthly shape differs from Global
// Solar Atlas (task 24 T3, Fred, 4 Dec 2026). No I/O. Tests: test/gsa-calib.test.mjs.
import { poaMonth } from '../public/js/calc.js';
import { lookup, sunRun } from '../public/js/grid.js';

export const DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const sum = (a) => a.reduce((s, x) => s + x, 0);
const norm = (a) => { const t = sum(a); return a.map((x) => x / t); };

// kWh/m2 a year from 12 monthly mean days (kWh/m2/day).
export const annualKwh = (daily) => sum(daily.map((v, m) => v * DAYS[m]));

// Monthly POA (kWh/m2/month) on the same month lengths as DAYS, at the given tilt facing the equator.
const poaMonths = ({ ghi, dif, lat, tilt }) => ghi.map((v, m) => poaMonth({ ghi: v, dif: dif[m], tilt, azimuth: 0, lat, month: m + 1, days: DAYS[m] }));

// Monthly shape difference, grid minus GSA as a fraction, at one node. GSA's country download has monthly PV output
// (PVOUT, optimum tilt, facing the equator) but only annual GHI, so GSA's monthly GHI shape is estimated as PVOUT times
// this app's GHI/POA ratio (calc.poaMonth at the same tilt) times `factor`, a per-month correction fitted at Manila
// against GSA's real monthly GHI (test/fixtures-gsa.mjs). Only the shape is compared: both sides are normalised.
export function shapeErrors({ ghi, dif, lat, tilt, pvout, factor }) {
  const ghiM = ghi.map((v, m) => v * DAYS[m]);
  const poa = poaMonths({ ghi, dif, lat, tilt });
  const gsaShape = norm(pvout.map((p, m) => p * (ghiM[m] / poa[m]) * factor[m]));
  const gridShape = norm(ghiM);
  return gridShape.map((g, m) => g / gsaShape[m] - 1);
}

// Per-month factor that makes shapeErrors zero at Manila against GSA's measured monthly GHI there.
export function manilaFactor({ ghi, dif, lat, tilt, pvout, gsaMonthly }) {
  const ghiM = ghi.map((v, m) => v * DAYS[m]);
  const poa = poaMonths({ ghi, dif, lat, tilt });
  const est = norm(pvout.map((p, m) => p * (ghiM[m] / poa[m])));
  return norm(gsaMonthly).map((s, m) => s / est[m]);
}


// The GSA fix file the app reads (public/data/gsa-fix.json), from GSA at 0.1 degree points and the NASA grid.
// rows: [lat, lon, GSA annual GHI kWh/m2, optimum tilt deg, PVOUT Jan..Dec] (scripts/data/gsa-lattice.json).
// k: per point, GSA annual over the NASA grid's annual there, minus 1, in thousandths (null where GSA has no point).
// run: { index: [from, to, dir, size] } where the monthly shape gap, averaged over the point and its eight neighbours
// (to damp pixel noise), has a run (grid.js sunRun); dir 1 = grid sunnier than GSA, -1 = less sunny.
export function buildFix(rows, nasa, factor) {
  const used = [];
  for (const [lat, lon, gsaYear, tilt, ...pvout] of rows) {
    const c = lookup(nasa, lat, lon);
    if (!c) continue;
    used.push({ lat, lon, k: gsaYear / annualKwh(c.ghi) - 1, gap: shapeErrors({ ghi: c.ghi, dif: c.dif, lat, tilt, pvout, factor }).map((e) => 100 * e) });
  }
  const STEP = 0.1, r1 = (v) => Math.round(v * 10) / 10;
  const lat0 = r1(Math.min(...used.map((u) => u.lat))), lon0 = r1(Math.min(...used.map((u) => u.lon)));
  const at = (lat, lon) => [Math.round((lat - lat0) / STEP), Math.round((lon - lon0) / STEP)];
  const nLat = Math.max(...used.map((u) => at(u.lat, u.lon)[0])) + 1, nLon = Math.max(...used.map((u) => at(u.lat, u.lon)[1])) + 1;
  const k = Array(nLat * nLon).fill(null), gap = Array(nLat * nLon).fill(null);
  for (const u of used) { const [i, j] = at(u.lat, u.lon); k[i * nLon + j] = Math.round(1000 * u.k); gap[i * nLon + j] = u.gap; }
  const run = {};
  for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++) {
    if (!gap[i * nLon + j]) continue;
    const near = [];
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const ii = i + di, jj = j + dj;
      if (ii >= 0 && ii < nLat && jj >= 0 && jj < nLon && gap[ii * nLon + jj]) near.push(gap[ii * nLon + jj]);
    }
    const r = sunRun(near[0].map((_, m) => Math.round(near.reduce((s, g) => s + g[m], 0) / near.length)));
    if (r) run[i * nLon + j] = [r.from, r.to, r.dir === 'high' ? 1 : -1, r.size];
  }
  return { lat0, lon0, step: STEP, nLat, nLon, k, run };
}
