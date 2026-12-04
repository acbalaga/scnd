import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annualKwh, shapeErrors, manilaFactor, buildFix, DAYS } from '../scripts/gsa-calib.mjs';
import { poaMonth } from '../public/js/calc.js';

const ghi = [4.5, 5.2, 5.8, 6.1, 5.6, 4.9, 4.6, 4.5, 4.6, 4.5, 4.3, 4.1];
const dif = ghi.map((g) => g * 0.45);

test('annualKwh sums mean days by month length (Feb 28.25)', () => {
  assert.equal(DAYS[1], 28.25);
  assert.ok(Math.abs(annualKwh(Array(12).fill(1)) - 365.25) < 1e-9);
});

const node = { ghi, dif, lat: 10.5, tilt: 11 };
const poa = ghi.map((g, m) => poaMonth({ ghi: g, dif: dif[m], tilt: 11, azimuth: 0, lat: 10.5, month: m + 1, days: DAYS[m] }));

test('shapeErrors is zero when GSA PV output has the same shape as the model POA', () => {
  const e = shapeErrors({ ...node, pvout: poa.map((p) => p * 0.8), factor: Array(12).fill(1) });
  e.forEach((x) => assert.ok(Math.abs(x) < 1e-9));
});

test('shapeErrors: a sunnier GSA January makes the grid read low in January', () => {
  const pv = poa.map((p, m) => (m === 0 ? p * 1.1 : p));
  const e = shapeErrors({ ...node, pvout: pv, factor: Array(12).fill(1) });
  assert.ok(e[0] < -0.08 && e[0] > -0.1, `Jan ${e[0]}`);
  e.slice(1).forEach((x) => assert.ok(x > 0 && x < 0.01));
});

test('shapeErrors applies the Manila factor month by month', () => {
  const factor = Array(12).fill(1); factor[5] = 1.05;
  const e = shapeErrors({ ...node, pvout: poa, factor });
  assert.ok(e[5] < -0.04);
});

test('manilaFactor makes shapeErrors zero at the point it was fitted on', () => {
  const gsaMonthly = [115, 129, 164, 180, 181, 159, 144, 143, 134, 126, 116, 107];
  const pv = poa.map((p, m) => p * (1 + 0.02 * Math.sin(m)));
  const factor = manilaFactor({ ...node, pvout: pv, gsaMonthly });
  const scaled = { ...node, ghi: gsaMonthly.map((v, m) => v / DAYS[m]), dif: gsaMonthly.map((v, m) => 0.45 * v / DAYS[m]) };
  shapeErrors({ ...scaled, pvout: pv, factor: manilaFactor({ ...scaled, pvout: pv, gsaMonthly }) }).forEach((x) => assert.ok(Math.abs(x) < 1e-9));
  assert.equal(factor.length, 12);
});


// A flat 2 x 2 NASA grid (lat 10 to 10.5, lon 120 to 120.5), the same everywhere.
const flat = { lat0: 10, lon0: 120, step: 0.5, nLat: 2, nLon: 2, ghi: Array(4).fill(ghi), dif: Array(4).fill(dif) };
const nasaYear = annualKwh(ghi);
const row = (lat, lon, gsaYear, pv = poa) => [lat, lon, gsaYear, 11, ...pv];

test('buildFix stores GSA annual over NASA annual per 0.1 degree point, in thousandths', () => {
  const fix = buildFix([row(10.1, 120.1, nasaYear * 1.05), row(10.2, 120.1, nasaYear * 0.9)], flat, Array(12).fill(1));
  assert.equal(fix.step, 0.1);
  assert.equal(fix.lat0, 10.1);
  assert.equal(fix.lon0, 120.1);
  assert.deepEqual([fix.nLat, fix.nLon], [2, 1]);
  assert.deepEqual(fix.k, [50, -100]);
});

test('buildFix leaves a hole as null and skips points outside the NASA grid', () => {
  const fix = buildFix([row(10.1, 120.1, nasaYear), row(10.3, 120.1, nasaYear), row(11.5, 120.1, nasaYear)], flat, Array(12).fill(1));
  assert.deepEqual(fix.k, [0, null, 0]);
});

test('buildFix records a run where the 3 x 3 neighbourhood agrees, and none where the shape matches', () => {
  // GSA a fifth sunnier October to April: the normalised grid reads about 8% low there (and about 11% high May to
  // September, the shorter run).
  const sunnyDry = poa.map((p, m) => (m <= 3 || m >= 9 ? p * 1.2 : p));
  const rows = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) rows.push(row(10.1 + i / 10, 120.1 + j / 10, nasaYear, sunnyDry));
  rows.push(row(10.5, 120.5, nasaYear)); // a matching point, out of the block's reach (block is 10.1 to 10.3, 120.1 to 120.3)
  const fix = buildFix(rows, flat, Array(12).fill(1));
  const centre = 1 * fix.nLon + 1;
  assert.equal(fix.run[centre][2], -1);
  assert.equal(fix.run[centre][0], 9);
  assert.equal(fix.run[centre][1], 3);
  assert.equal(fix.nLon, 5);
  assert.equal(fix.run[4 * fix.nLon + 4], undefined);
});
