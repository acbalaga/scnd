// Typical-year irradiance grid lookup. Pure apart from the one static JSON load.
// Grid layout: cell (i, j) is at lat0 + i*step, lon0 + j*step; index = i*nLon + j.
// Values are monthly means, Jan to Dec. GHI and diffuse in kWh/m2/day. (Air temperature was dropped 14 Nov 2026, ticket #54.)

let cached = null;

export async function loadGrid(url = new URL('../data/ph-grid.json', import.meta.url)) {
  cached ??= fetch(url).then((r) => {
    if (!r.ok) throw new Error(`Grid load failed: HTTP ${r.status}`);
    return r.json();
  });
  return cached;
}

// Bilinear interpolation of the four surrounding cells for one field.
// Returns 12 monthly values, or null if outside the grid or any corner has no data.
export function interpolate(grid, field, lat, lon) {
  const { lat0, lon0, step, nLat, nLon } = grid;
  const fi = (lat - lat0) / step, fj = (lon - lon0) / step;
  if (!(fi >= 0 && fj >= 0 && fi <= nLat - 1 && fj <= nLon - 1)) return null;
  const i = Math.min(Math.floor(fi), nLat - 2), j = Math.min(Math.floor(fj), nLon - 2);
  const ty = fi - i, tx = fj - j;
  const cell = (a, b) => grid[field][a * nLon + b];
  const c = [cell(i, j), cell(i, j + 1), cell(i + 1, j), cell(i + 1, j + 1)];
  if (c.some((x) => !x)) return null;
  const w = [(1 - ty) * (1 - tx), (1 - ty) * tx, ty * (1 - tx), ty * tx];
  return c[0].map((_, m) => c.reduce((s, cv, k) => s + w[k] * cv[m], 0));
}

// { ghi, dif } monthly arrays for a point, or null outside coverage.
export function lookup(grid, lat, lon) {
  const ghi = interpolate(grid, 'ghi', lat, lon);
  const dif = interpolate(grid, 'dif', lat, lon);
  return ghi && dif ? { ghi, dif } : null;
}

// Diffuse fraction below this in any month marks a very clear dry-season location.
// Found in the 2001-2020 NASA POWER climatology (built 29 Sep 2026): 42 cell-months (26 cells) in Feb to Apr
// around Mindoro, Panay, northern Palawan and the seas west of Luzon, minimum 0.279. NASA also reads up to ~8% low in the dry season
// (README "Spike 2 result"), so results there should carry a caveat in the UI.
export const LOW_DIFFUSE_FRACTION = 0.3;

// True if any month at this point has a diffuse fraction below LOW_DIFFUSE_FRACTION.
export function isLowDiffuse(point) {
  return point.ghi.some((g, m) => point.dif[m] / g < LOW_DIFFUSE_FRACTION);
}

// Sun-data caution (task 24 T3; Fred, 4 Dec 2026, replacing the 3 Dec cell-edge rule). The app scales the grid to Global Solar
// Atlas annual GHI (applyGsa), which fixes the level, but NASA's monthly shape can still differ from GSA's, mostly in a run of months
// (Laoag reads low in the dry season, Baguio high in the wet; docs/gsa-check-2026-12-04.md). The estimate carries about 4 points of noise per month,
// so only a run counts (scripts/apply-gsa.mjs precomputes it per 0.1 degree point): SUN_RUN.months or more consecutive months (wrapping December to January) past SUN_RUN.pct, all the
// same way.
export const SUN_RUN = { pct: 5, months: 3 };

// Longest qualifying run in 12 monthly percentages, as { from, to, dir, size }: from and to are month indexes (0 = Jan,
// to may be before from when the run wraps), dir 'high' when the grid is sunnier than GSA, size the run's mean gap in
// whole percent. null when there is no run. Ties go to the larger gap.
export function sunRun(pct) {
  if (!Array.isArray(pct) || pct.length !== 12 || !pct.every(Number.isFinite)) return null;
  const sign = pct.map((v) => (v > SUN_RUN.pct ? 1 : v < -SUN_RUN.pct ? -1 : 0));
  let best = null;
  const consider = (from, len, s) => {
    if (len < SUN_RUN.months) return;
    const idx = Array.from({ length: len }, (_, q) => (from + q) % 12);
    const size = Math.round(idx.reduce((t, m) => t + Math.abs(pct[m]), 0) / len);
    if (!best || len > best.len || (len === best.len && size > best.size)) best = { from, to: idx[len - 1], dir: s > 0 ? 'high' : 'low', size, len };
  };
  if (sign.every((s) => s !== 0 && s === sign[0])) consider(0, 12, sign[0]);
  else {
    for (let m = 0; m < 12; m++) {
      const s = sign[m];
      if (s === 0 || sign[(m + 11) % 12] === s) continue; // not the start of a run
      let len = 1;
      while (len < 12 && sign[(m + len) % 12] === s) len++;
      consider(m, len, s);
    }
  }
  if (!best) return null;
  const { len, ...run } = best;
  return run;
}

// GSA fix (public/data/gsa-fix.json, scripts/apply-gsa.mjs): per 0.1 degree point, k = GSA annual GHI over this grid's,
// minus 1, in thousandths, and the sun run where there is one. Index of a location in it, or -1 outside.
function fixIndex(fix, lat, lon) {
  if (!fix || !Number.isFinite(lat) || !Number.isFinite(lon)) return -1;
  const i = Math.round((lat - fix.lat0) / fix.step), j = Math.round((lon - fix.lon0) / fix.step);
  return i >= 0 && i < fix.nLat && j >= 0 && j < fix.nLon ? i * fix.nLon + j : -1;
}

// GHI and diffuse at a location scaled to Global Solar Atlas annual GHI (both by one factor, so the monthly shape and the
// diffuse fraction stay NASA's), with gsa: true; or unchanged with gsa: false where GSA has no point (open sea, outside).
export function applyGsa(climate, fix, lat, lon) {
  if (!climate) return null;
  const n = fixIndex(fix, lat, lon), k = n < 0 ? null : fix.k[n];
  if (!Number.isFinite(k)) return { ...climate, gsa: false };
  const f = 1 + k / 1000;
  return { ghi: climate.ghi.map((v) => v * f), dif: climate.dif.map((v) => v * f), gsa: true };
}

// The sun run at a location as { from, to, dir, size } (see sunRun), or null.
export function sunCaution(fix, lat, lon) {
  const n = fixIndex(fix, lat, lon), r = n < 0 ? null : fix.run?.[n];
  return r ? { from: r[0], to: r[1], dir: r[2] > 0 ? 'high' : 'low', size: r[3] } : null;
}

let fixCached = null;
export async function loadFix(url = new URL('../data/gsa-fix.json', import.meta.url)) {
  fixCached ??= fetch(url).then((r) => {
    if (!r.ok) throw new Error(`GSA fix load failed: HTTP ${r.status}`);
    return r.json();
  });
  return fixCached;
}
