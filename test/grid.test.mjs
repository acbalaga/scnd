import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { interpolate, isLowDiffuse, isNearCellEdge, CELL_EDGE_NEAR, lookup, LOW_DIFFUSE_FRACTION } from '../public/js/grid.js';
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

// Spike 2 NASA POWER monthly means, 2020 to 2023, day-weighted annual mean in kWh/m2/day.
// Recomputed 29 Sep 2026 from the same API call and coordinates as public/spike2.html.
// The grid is the 2001-2020 climatology, so a few percent of difference is expected.
const SPIKE2_ANNUAL_MEAN = { laoag: 5.320, iloilo: 5.156, cebu: 4.972, davao: 4.961 };
const SITES = { laoag: [18.2, 120.6], iloilo: [10.7, 122.6], cebu: [10.3, 123.9], davao: [7.1, 125.6] };
for (const [name, [lat, lon]] of Object.entries(SITES)) {
  test(`${name} annual GHI within 8% of spike 2`, opts, () => {
    const ghi = lookup(real, lat, lon).ghi;
    const mean = ghi.reduce((s, v, m) => s + v * DAYS[m], 0) / 365.25;
    assert.ok(Math.abs(mean / SPIKE2_ANNUAL_MEAN[name] - 1) <= 0.08, `${name} ${mean.toFixed(3)} vs ${SPIKE2_ANNUAL_MEAN[name]}`);
  });
}

// T3 (task 24, Fred, 3 Dec 2026). NASA POWER sun cells are 1 degree with centres on the half degrees, so cell edges are the
// whole degrees. Manila sat on one (121.0 E) and read 10 to 23% too sunny before the P0-2 fix.
test('isNearCellEdge: on an edge, and at the 0.1 degree boundary, is true; 0.2 away is false', () => {
  assert.equal(CELL_EDGE_NEAR, 0.1);
  assert.equal(isNearCellEdge(10.7, 123.0), true);    // Bacolod: on a longitude edge
  assert.equal(isNearCellEdge(10.3, 123.9), true);    // Cebu: 0.1 from a longitude edge
  assert.equal(isNearCellEdge(15.1, 120.6), true);    // Angeles: 0.1 from a latitude edge (float: 15.1 - 15 is 0.0999...)
  assert.equal(isNearCellEdge(10.3, 123.8), false);   // 0.2 from the edge on both axes
  assert.equal(isNearCellEdge(10.7, 122.6), false);   // Iloilo: 0.3 from the nearest edge
  assert.equal(isNearCellEdge(8.5, 124.6), false);    // Cagayan de Oro: mid-cell
});
test('isNearCellEdge works for any typed coordinate and rejects junk', () => {
  assert.equal(isNearCellEdge(12.05, 121.5), true);   // 0.05 from a latitude edge
  assert.equal(isNearCellEdge(12.5, 121.5), false);   // centre of a cell
  assert.equal(isNearCellEdge(-3.95, 121.5), true);   // negative latitudes use the same whole-degree edges
  assert.equal(isNearCellEdge(NaN, 121), false);
  assert.equal(isNearCellEdge(undefined, undefined), false);
});
test('isNearCellEdge is false inside the Metro Manila patch that Global Solar Atlas checked', () => {
  assert.equal(isNearCellEdge(14.6, 121.0), false);   // Manila: on the edge, but fixed and within 5% of GSA (P0-2)
  assert.equal(isNearCellEdge(14.7, 121.0), false);   // Quezon City
  assert.equal(isNearCellEdge(14.4, 121.0), false);   // patch corner
  assert.equal(isNearCellEdge(14.3, 121.0), true);    // just outside the patch
  assert.equal(isNearCellEdge(14.6, 121.2), false);   // outside the edge distance anyway
});
