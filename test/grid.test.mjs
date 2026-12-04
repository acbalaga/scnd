import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { interpolate, isLowDiffuse, lookup, LOW_DIFFUSE_FRACTION, sunRun, sunCaution, applyGsa } from '../public/js/grid.js';
import { GSA_MANILA_GHI_KWH_M2_MONTH } from './fixtures-gsa.mjs';

const GRID_PATH = new URL('../public/data/ph-grid.json', import.meta.url);
const DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Synthetic 2x2 grid: value = 10*i + j + month index, so bilinear results are easy to check.
const tiny = (() => {
  const cells = [];
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) cells.push(Array.from({ length: 12 }, (_, m) => 10 * i + j + m));
  return { lat0: 10, lon0: 120, step: 0.5, nLat: 2, nLon: 2, ghi: cells, dif: cells };
})();

test('interpolate returns the cell value at a grid node', () => {
  assert.equal(interpolate(tiny, 'ghi', 10.5, 120)[0], 10);
});
test('interpolate is bilinear at the cell centre', () => {
  assert.ok(Math.abs(interpolate(tiny, 'ghi', 10.25, 120.25)[3] - (5.5 + 3)) < 1e-9);
});
test('interpolate returns null outside the grid or on a no-data corner', () => {
  assert.equal(interpolate(tiny, 'ghi', 9, 120.2), null);
  assert.equal(interpolate({ ...tiny, ghi: [null, ...tiny.ghi.slice(1)] }, 'ghi', 10.25, 120.25), null);
});
test('lookup returns GHI and diffuse', () => {
  assert.deepEqual(Object.keys(lookup(tiny, 10.2, 120.2)), ['ghi', 'dif']);
});

// Checks below need the real grid from `node scripts/build-grid.mjs`.
const hasGrid = existsSync(GRID_PATH);
const real = hasGrid ? JSON.parse(readFileSync(GRID_PATH, 'utf8')) : null;
const opts = { skip: hasGrid ? false : 'public/data/ph-grid.json not built yet' };

test('grid file is under 250 KB', opts, () => {
  assert.ok(statSync(GRID_PATH).size < 250 * 1024);
});
// Ticket #38 (Fred, 14 Nov 2026): Metro Manila nodes take NASA's inland cell (scripts/build-grid.mjs INLAND_NODES).
// Blended with the Manila Bay cell, 8 of 12 months were more than 5% sunnier than GSA (up to +10% in January).
test('Manila GHI within 5% of Global Solar Atlas in every month', opts, () => {
  const g = lookup(real, 14.6, 121.0).ghi;
  g.forEach((v, m) => {
    const r = (v * DAYS[m]) / GSA_MANILA_GHI_KWH_M2_MONTH[m];
    assert.ok(Math.abs(r - 1) <= 0.05, `month ${m + 1}: ${((r - 1) * 100).toFixed(1)}%`);
  });
});
test('Manila annual GHI within 5% of Global Solar Atlas', opts, () => {
  const g = lookup(real, 14.6, 121.0).ghi;
  const nasa = g.reduce((s, v, m) => s + v * DAYS[m], 0);
  const gsa = GSA_MANILA_GHI_KWH_M2_MONTH.reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(nasa / gsa - 1) <= 0.05, `NASA ${nasa.toFixed(0)} vs GSA ${gsa.toFixed(0)} kWh/m2/yr`);
});
// Bound is 0.3 to 0.7 everywhere, except cells flagged by isLowDiffuse (very clear dry season),
// which may go down to 0.27. Flagged cells must be the Feb to Apr clear-sky set only.
test('diffuse fraction is 0.3 to 0.7, or 0.27 to 0.7 for flagged low-diffuse cells', opts, () => {
  real.ghi.forEach((g, k) => {
    const flagged = isLowDiffuse({ ghi: g, dif: real.dif[k] });
    g.forEach((v, m) => {
      const f = real.dif[k][m] / v;
      assert.ok(f >= (flagged ? 0.27 : LOW_DIFFUSE_FRACTION) && f <= 0.7, `cell ${k} month ${m + 1}: ${f.toFixed(3)}`);
      if (flagged && f < LOW_DIFFUSE_FRACTION) assert.ok(m >= 1 && m <= 3, `cell ${k}: low diffuse outside Feb-Apr (month ${m + 1})`);
    });
  });
});
test('isLowDiffuse flags synthetic clear-sky points and passes normal ones', () => {
  const ghi = Array(12).fill(5);
  assert.equal(isLowDiffuse({ ghi, dif: Array(12).fill(2) }), false);
  assert.equal(isLowDiffuse({ ghi, dif: Array(12).fill(1.4) }), true);
});
test('isLowDiffuse is true in the Mindoro dry-season area and false at Manila', opts, () => {
  assert.equal(isLowDiffuse(lookup(real, 11.5, 121.0)), true);
  assert.equal(isLowDiffuse(lookup(real, 14.6, 121.0)), false);
});

// Task 24 T3 (Fred, 4 Dec 2026): at every 0.1 degree point Global Solar Atlas covers, the app scales NASA's GHI and
// diffuse to GSA annual GHI (public/data/gsa-fix.json, scripts/apply-gsa.mjs). Reference: GSA at the 17 city points
// (scripts/data/gsa-points.json, box means over the same +-0.05 degree).
const FIX_PATH = new URL('../public/data/gsa-fix.json', import.meta.url);
const fixReal = existsSync(FIX_PATH) ? JSON.parse(readFileSync(FIX_PATH, 'utf8')) : null;
const fixOpts = { skip: hasGrid && fixReal ? false : 'public/data/gsa-fix.json not built yet' };
const GSA_POINTS = JSON.parse(readFileSync(new URL('../scripts/data/gsa-points.json', import.meta.url), 'utf8')).points;
const year = (c) => c.ghi.reduce((s, v, m) => s + v * DAYS[m], 0);

// A 2 x 2 fix at 0.1 degree: lat 10.0 to 10.1, lon 120.0 to 120.1, one hole, one run.
const fixTiny = { lat0: 10, lon0: 120, step: 0.1, nLat: 2, nLon: 2, k: [50, -100, null, 0], run: { 3: [10, 2, -1, 12] } };
const flatClimate = { ghi: Array(12).fill(5), dif: Array(12).fill(2) };

test('applyGsa scales GHI and diffuse by the stored factor and says so', () => {
  const a = applyGsa(flatClimate, fixTiny, 10, 120);
  assert.equal(a.gsa, true);
  assert.ok(Math.abs(a.ghi[0] - 5.25) < 1e-12 && Math.abs(a.dif[0] - 2.1) < 1e-12);
  assert.ok(Math.abs(applyGsa(flatClimate, fixTiny, 10, 120.1).ghi[5] - 4.5) < 1e-12);
});
test('applyGsa rounds to the 0.1 degree point and leaves NASA as is where GSA has nothing', () => {
  assert.equal(applyGsa(flatClimate, fixTiny, 10.04, 119.96).gsa, true);   // rounds to 10.0, 120.0
  const hole = applyGsa(flatClimate, fixTiny, 10.1, 120);
  assert.equal(hole.gsa, false);
  assert.deepEqual(hole.ghi, flatClimate.ghi);
  assert.equal(applyGsa(flatClimate, fixTiny, 12, 125).gsa, false);       // outside the fix
  assert.equal(applyGsa(flatClimate, null, 10, 120).gsa, false);          // no fix file
  assert.equal(applyGsa(null, fixTiny, 10, 120), null);
});
test('sunCaution reads the stored run at the point', () => {
  assert.deepEqual(sunCaution(fixTiny, 10.1, 120.1), { from: 10, to: 2, dir: 'low', size: 12 });
  assert.equal(sunCaution(fixTiny, 10, 120), null);
  assert.equal(sunCaution(fixTiny, 30, 120), null);
  assert.equal(sunCaution(null, 10.1, 120.1), null);
});
test('every city point matches Global Solar Atlas annual GHI within 0.5%', fixOpts, () => {
  for (const [name, p] of Object.entries(GSA_POINTS)) {
    const c = applyGsa(lookup(real, p.lat, p.lon), fixReal, p.lat, p.lon);
    assert.equal(c.gsa, true, name);
    assert.ok(Math.abs(year(c) / p.GHI.box - 1) <= 0.005, `${name}: ${year(c).toFixed(0)} vs GSA ${p.GHI.box}`);
  }
});
test('Manila with the GSA fix is still within 5% of GSA in every month', fixOpts, () => {
  const c = applyGsa(lookup(real, 14.6, 121.0), fixReal, 14.6, 121.0);
  c.ghi.forEach((v, m) => {
    const r = (v * DAYS[m]) / GSA_MANILA_GHI_KWH_M2_MONTH[m];
    assert.ok(Math.abs(r - 1) <= 0.05, `month ${m + 1}: ${((r - 1) * 100).toFixed(1)}%`);
  });
});
test('the fix file carries the GSA citation', fixOpts, () => {
  assert.match(fixReal.meta.source, /Global Solar Atlas 2\.0/);
  assert.match(fixReal.meta.source, /CC BY 4\.0/);
  assert.ok(statSync(FIX_PATH).size < 120 * 1024);
});
test('sunCaution on the real data: Laoag reads low in the dry season; Baguio, Cebu, Iloilo and Manila are clear', fixOpts, () => {
  const laoag = sunCaution(fixReal, 18.2, 120.6);
  assert.equal(laoag?.dir, 'low');
  assert.ok([9, 10, 11, 0].includes(laoag.from), `Laoag from ${laoag.from}`);
  assert.equal(sunCaution(fixReal, 16.4, 120.6), null);                // Baguio: its gap was level (+6.7% a year), now fixed
  assert.equal(sunCaution(fixReal, 10.3, 123.9), null);
  assert.equal(sunCaution(fixReal, 10.7, 122.6), null);
  assert.equal(sunCaution(fixReal, 14.6, 121.0), null);
});

// sunRun: the longest run of 3 or more consecutive months (wrapping Dec to Jan) where the grid differs from GSA by more
// than 5%, all the same way. Values in whole percent, grid minus GSA. Used by scripts/apply-gsa.mjs.
test('sunRun finds a run that wraps from November to March, reading low', () => {
  const r = sunRun([-12, -9, -7, -3, 0, 2, 3, 1, 0, -2, -8, -15]);
  assert.deepEqual(r, { from: 10, to: 2, dir: 'low', size: 10 });
});
test('sunRun: two months is not a run; exactly 5% does not count; mixed signs break the run', () => {
  assert.equal(sunRun([8, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), null);
  assert.equal(sunRun([5, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0]), null);
  assert.equal(sunRun([8, -9, 8, -9, 8, 0, 0, 0, 0, 0, 0, 0]), null);
});
test('sunRun picks the longer of two runs and reports reading high; all twelve months is one run', () => {
  assert.deepEqual(sunRun([0, 0, 6, 7, 8, 0, 6, 9, 7, 8, 0, 0]), { from: 6, to: 9, dir: 'high', size: 8 });
  assert.deepEqual(sunRun(Array(12).fill(-7)), { from: 0, to: 11, dir: 'low', size: 7 });
});
test('sunRun rejects junk', () => {
  assert.equal(sunRun(null), null);
  assert.equal(sunRun([1, 2]), null);
});
