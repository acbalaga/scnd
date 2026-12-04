import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as c from '../public/js/calc.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const poaCases = JSON.parse(readFileSync(new URL('./fixtures-poa.json', import.meta.url), 'utf8')).cases;

// ---- poaMonth: pvlib golden cases, pass rule +/-3% ----
for (const k of poaCases) {
  test(`poaMonth golden: ${k.name}, month ${k.month}`, () => {
    const v = c.poaMonth({ ghi: k.ghi, dif: k.dif, tilt: k.tilt, azimuth: k.azimuth, lat: k.lat, month: k.month, days: k.days });
    const err = v / k.kwhPerM2 - 1;
    assert.ok(Math.abs(err) <= 0.03, `${k.name} m${k.month}: ${v.toFixed(2)} vs pvlib ${k.kwhPerM2} (${(err * 100).toFixed(2)}%)`);
  });
}
test('poaMonth: flat plane returns GHI x days', () => {
  near(c.poaMonth({ ghi: 5, dif: 2, tilt: 0, azimuth: 0, lat: 14.6, month: 3 }), 5 * 31, 0.5);
});
test('poaMonth edge: bad input returns an error object', () => {
  assert.ok(c.isError(c.poaMonth({ ghi: 5, dif: 6, tilt: 10, azimuth: 0, lat: 14.6, month: 1 })));
  assert.ok(c.isError(c.poaMonth({ ghi: 5, dif: 2, tilt: 10, azimuth: 0, lat: 14.6, month: 13 })));
  assert.ok(c.isError(c.poaMonth({ ghi: NaN, dif: 2, tilt: 10, azimuth: 0, lat: 14.6, month: 1 })));
});

// ---- splitPeriod, poaPeriod ----
test('splitPeriod golden: 15 Jan to 14 Feb is 17 days in Jan and 13 in Feb', () => {
  assert.deepEqual(c.splitPeriod('2026-01-15', '2026-02-14'), [{ year: 2026, month: 1, days: 17 }, { year: 2026, month: 2, days: 13 }]);
});
test('splitPeriod edge: reversed, same-day, over 62 days and bad dates are errors', () => {
  assert.equal(c.splitPeriod('2026-02-14', '2026-01-15').error, 'bad_period');
  assert.equal(c.splitPeriod('2026-01-15', '2026-01-15').error, 'bad_period');
  assert.equal(c.splitPeriod('2026-01-01', '2026-04-01').error, 'bad_period');
  assert.ok(c.isError(c.splitPeriod('', '2026-01-15')));
});
test('poaPeriod golden: a whole calendar month matches poaMonth', () => {
  const ghi = Array(12).fill(5), dif = Array(12).fill(2);
  const a = c.poaPeriod({ ghi, dif, tilt: 10, azimuth: 0, lat: 14.6, start: '2026-03-01', end: '2026-04-01' });
  near(a.hPoa, c.poaMonth({ ghi: 5, dif: 2, tilt: 10, azimuth: 0, lat: 14.6, month: 3 }), 1e-9);
  assert.equal(a.days, 31); assert.equal(a.midMonth, 3); assert.equal(a.midYear, 2026);
});
test('poaPeriod golden: a straddling period weights each month by its days', () => {
  const ghi = [4, 6, ...Array(10).fill(5)], dif = Array(12).fill(2);
  const a = c.poaPeriod({ ghi, dif, tilt: 0, azimuth: 0, lat: 14.6, start: '2026-01-16', end: '2026-02-16' });
  near(a.hPoa, (16 * 4 + 15 * 6) * 1, 3); assert.equal(a.midMonth, 1);
});
test('poaPeriod edge: a bad period returns an error object', () => {
  assert.ok(c.isError(c.poaPeriod({ ghi: Array(12).fill(5), dif: Array(12).fill(2), tilt: 10, azimuth: 0, lat: 14.6, start: '2026-03-10', end: '2026-03-01' })));
});

// ---- performanceRatio ----
test('performanceRatio golden: 480 kWh, 4 kWp, 160 kWh/m2 = 0.75', () => near(c.performanceRatio({ eKwh: 480, kWp: 4, hPoa: 160 }), 0.75));
test('performanceRatio edge: zero irradiation and negative energy are errors', () => {
  assert.ok(c.isError(c.performanceRatio({ eKwh: 480, kWp: 4, hPoa: 0 })));
  assert.ok(c.isError(c.performanceRatio({ eKwh: -1, kWp: 4, hPoa: 100 })));
});

// ---- expectedEnergy ----
test('expectedEnergy golden: 4 kWp x 150 x 0.75 = 450', () => near(c.expectedEnergy({ kWp: 4, hPoa: 150, pr: 0.75 }), 450));
test('expectedEnergy edge: zero kWp is an error', () => assert.ok(c.isError(c.expectedEnergy({ kWp: 0, hPoa: 150, pr: 0.75 }))));

// ---- prBand, isDrySeason ----
test('prBand golden: boundaries, dry and wet season', () => {
  assert.equal(c.prBand(0.75, 7), 'green');
  assert.equal(c.prBand(0.70, 7), 'amber');
  assert.equal(c.prBand(0.64, 7), 'red');      // wet season floor 0.65
  assert.equal(c.prBand(0.64, 1), 'amber');    // dry season floor 0.62
  assert.equal(c.prBand(0.62, 12), 'amber');
  assert.equal(c.prBand(0.619, 12), 'red');
});
test('prBand edge: bad month is an error', () => assert.ok(c.isError(c.prBand(0.7, 0))));
test('isDrySeason golden and edge: Nov to May dry, Jun to Oct wet', () => {
  assert.deepEqual([5, 6, 10, 11].map(c.isDrySeason), [true, false, false, true]);
});

// ---- redFlag ----
test('redFlag golden: two consecutive reds', () => assert.equal(c.redFlag(['green', 'red', 'red']), true));
test('redFlag edge: single red, red-amber-red, empty', () => {
  assert.equal(c.redFlag(['green', 'red']), false);
  assert.equal(c.redFlag(['red', 'amber', 'red']), false);
  assert.equal(c.redFlag([]), false);
});

// ---- weatherIndex, weatherSplit, weatherCall ----
test('weatherIndex golden: 140 / 160 = 0.875', () => near(c.weatherIndex({ hActual: 140, hTypical: 160 }), 0.875));
test('weatherIndex edge: zero typical is an error', () => assert.ok(c.isError(c.weatherIndex({ hActual: 1, hTypical: 0 }))));
test('weatherSplit golden: 500 typical, WI 0.9, 400 actual = 50 weather + 50 system', () => {
  const r = c.weatherSplit({ eTypical: 500, wi: 0.9, eActual: 400 });
  near(r.weather, 50); near(r.system, 50); near(r.total, 100);
});
test('weatherSplit edge: system part goes negative when output beats the weather-adjusted expectation', () => {
  assert.ok(c.weatherSplit({ eTypical: 500, wi: 0.9, eActual: 460 }).system < 0);
  assert.ok(c.isError(c.weatherSplit({ eTypical: 0, wi: 0.9, eActual: 1 })));
});
test('weatherCall golden: 0.92 and 0.90 agree', () => {
  const r = c.weatherCall(0.92, 0.90); near(r.wi, 0.91); assert.equal(r.uncertain, false); assert.equal(r.source, 'both'); assert.equal(r.inferred, false);
});
test('weatherCall edge: more than 5 points apart is uncertain; NaN is an error', () => {
  assert.equal(c.weatherCall(0.95, 0.88).uncertain, true);
  assert.ok(c.isError(c.weatherCall(NaN, 0.9)));
});
test('weatherCall edge: one missing source is inferred, both missing is null', () => {
  assert.deepEqual(c.weatherCall(null, 0.9), { wi: 0.9, uncertain: false, source: 'nasa', inferred: true });
  assert.deepEqual(c.weatherCall(0.93, null), { wi: 0.93, uncertain: false, source: 'satellite', inferred: true });
  assert.equal(c.weatherCall(null, null), null);
});

// ---- weatherBaseline, weatherIndexPeriod ----
// Synthetic daily series: 5.0 kWh/m2/day everywhere in 2020 to 2025 (a 2026 value must not enter the baseline).
const dailySeries = (fn) => {
  const out = {};
  for (let t = Date.parse('2020-01-01'); t <= Date.parse('2026-09-20'); t += 86400000) { const d = new Date(t).toISOString().slice(0, 10); out[d] = fn(d); }
  return out;
};
test('weatherBaseline golden: constant 5.0 in 2020 to 2025 gives 5.0 every month, ignoring 2026', () => {
  const b = c.weatherBaseline(dailySeries((d) => (d < '2026' ? 5 : 99)));
  assert.equal(b.length, 12); b.forEach((v) => near(v, 5));
});
test('weatherBaseline edge: too few valid days is an error', () => {
  assert.equal(c.weatherBaseline(dailySeries((d) => (d.slice(5, 7) === '04' ? null : 5))).error, 'no_baseline');
  assert.equal(c.weatherBaseline({}).error, 'no_baseline');
});
test('weatherIndexPeriod golden: 4.5 against a 5.0 baseline is 0.9 across a month boundary', () => {
  const daily = dailySeries((d) => (d < '2026' ? 5 : 4.5));
  const r = c.weatherIndexPeriod({ daily, baseline: Array(12).fill(5), start: '2026-01-15', end: '2026-02-14' });
  near(r.wi, 0.9); assert.equal(r.days, 30); assert.equal(r.validDays, 30);
});
test('weatherIndexPeriod edge: under 80% coverage returns null, bad period is an error', () => {
  const daily = dailySeries((d) => (d < '2026-01-25' ? 4.5 : null));
  assert.equal(c.weatherIndexPeriod({ daily, baseline: Array(12).fill(5), start: '2026-01-15', end: '2026-02-14' }), null);
  assert.ok(c.isError(c.weatherIndexPeriod({ daily, baseline: Array(12).fill(5), start: '2026-02-14', end: '2026-01-15' })));
  assert.ok(c.isError(c.weatherIndexPeriod({ daily, baseline: [1], start: '2026-01-15', end: '2026-02-14' })));
});

test('judgedPr golden: a trusted weather call judges on adjusted PR and scales the expectation', () => {
  const r = c.judgedPr({ pr: 0.58, expectedKwh: 600, call: { wi: 0.75, uncertain: false } });
  near(r.pr, 0.58 / 0.75); near(r.expectedKwh, 450); assert.equal(r.basis, 'weather');
  assert.equal(c.prBand(r.pr, 7), 'green');
});
test('judgedPr edge: no call or an uncertain one stays on the typical year; bad input is an error', () => {
  assert.deepEqual(c.judgedPr({ pr: 0.58, expectedKwh: 600, call: null }), { pr: 0.58, expectedKwh: 600, basis: 'typical' });
  assert.equal(c.judgedPr({ pr: 0.58, expectedKwh: 600, call: { wi: 0.75, uncertain: true } }).basis, 'typical');
  assert.ok(c.isError(c.judgedPr({ pr: NaN, expectedKwh: 600, call: null })));
});
// Ticket #40 (Fred, 14 Nov 2026): a one-source (inferred) index may clear a low month but may not make one. Manila had
// almost no satellite data in 2026, and NASA POWER alone gave indices up to 1.20, which turns a healthy 0.78 into 0.65.
test('judgedPr edge: an inferred index that would lower the band is not used', () => {
  const r = c.judgedPr({ pr: 0.78, expectedKwh: 600, month: 8, call: { wi: 1.25, uncertain: false, inferred: true } });
  assert.equal(r.basis, 'typical'); assert.equal(r.inferredRejected, true); near(r.pr, 0.78); near(r.expectedKwh, 600); near(r.prWeather, 0.78 / 1.25);
  // amber to red is a lower band too (dry season: amber floor 0.62)
  const a = c.judgedPr({ pr: 0.66, expectedKwh: 600, month: 1, call: { wi: 1.10, uncertain: false, inferred: true } });
  assert.equal(a.basis, 'typical'); assert.equal(a.inferredRejected, true);
});
test('judgedPr golden: an inferred index may lift a band or keep it, and a cross-checked one may lower it', () => {
  const up = c.judgedPr({ pr: 0.58, expectedKwh: 600, month: 8, call: { wi: 0.8, uncertain: false, inferred: true } });
  assert.equal(up.basis, 'weather'); near(up.pr, 0.725); assert.equal(up.inferredRejected, undefined);
  const same = c.judgedPr({ pr: 0.85, expectedKwh: 600, month: 8, call: { wi: 1.05, uncertain: false, inferred: true } });
  assert.equal(same.basis, 'weather'); near(same.pr, 0.85 / 1.05);
  const both = c.judgedPr({ pr: 0.78, expectedKwh: 600, month: 8, call: { wi: 1.25, uncertain: false, inferred: false } });
  assert.equal(both.basis, 'weather'); near(both.pr, 0.624);
});
test('judgedPr edge: an inferred call needs the month to compare bands', () => {
  assert.ok(c.isError(c.judgedPr({ pr: 0.78, expectedKwh: 600, call: { wi: 1.25, uncertain: false, inferred: true } })));
});
test('judgedPr edge: a weather index that lifts a plausible PR above 0.90 is rejected for the typical year', () => {
  // The example's August bill: PR 0.79 against a typical year, NASA-only index 0.657 -> 1.20.
  const r = c.judgedPr({ pr: 0.79, expectedKwh: 556, call: { wi: 0.657, uncertain: false } });
  assert.equal(r.basis, 'typical'); assert.equal(r.weatherRejected, true); near(r.pr, 0.79); near(r.expectedKwh, 556); near(r.prWeather, 0.79 / 0.657);
  // Up to 0.90 the adjustment stands; a PR already too high before weather keeps the adjustment (the inputs are the suspect).
  assert.equal(c.judgedPr({ pr: 0.70, expectedKwh: 556, call: { wi: 0.8, uncertain: false } }).basis, 'weather');
  assert.equal(c.judgedPr({ pr: 0.95, expectedKwh: 556, call: { wi: 0.9, uncertain: false } }).basis, 'weather');
});
test('prTooHigh golden: above 0.90 is implausible, 0.90 itself and non-numbers are not', () => {
  assert.equal(c.prTooHigh(0.91), true); assert.equal(c.prTooHigh(1.2), true);
  assert.equal(c.prTooHigh(0.90), false); assert.equal(c.prTooHigh(0.78), false); assert.equal(c.prTooHigh(NaN), false);
});
test('isConsecutive golden: next starts on the end date, or up to 7 days either side', () => {
  assert.equal(c.isConsecutive({ end: '2026-07-01' }, { start: '2026-07-01' }), true);
  assert.equal(c.isConsecutive({ end: '2026-07-01' }, { start: '2026-07-08' }), true);
});
test('isConsecutive edge: a skipped month or a missing date is not consecutive', () => {
  assert.equal(c.isConsecutive({ end: '2026-07-01' }, { start: '2026-08-01' }), false);
  assert.equal(c.isConsecutive({ end: '' }, { start: '2026-07-01' }), false);
});
test('overlapDays golden: shared days; back-to-back bills share none', () => {
  assert.equal(c.overlapDays({ start: '2026-06-01', end: '2026-07-01' }, { start: '2026-06-21', end: '2026-07-21' }), 10);
  assert.equal(c.overlapDays({ start: '2026-06-01', end: '2026-07-01' }, { start: '2026-07-01', end: '2026-08-01' }), 0);
});
test('overlapDays edge: identical periods share all days; bad dates share none', () => {
  assert.equal(c.overlapDays({ start: '2026-06-01', end: '2026-07-01' }, { start: '2026-06-01', end: '2026-07-01' }), 30);
  assert.equal(c.overlapDays({ start: '', end: '2026-07-01' }, { start: '2026-06-01', end: '2026-07-01' }), 0);
});

// ---- energySplit ----
test('energySplit golden, hybrid: G 400, X 50, C 120, D 108, I 200 -> S 338, L 538 (matches hybridBalance)', () => {
  const r = c.energySplit({ g: 400, x: 50, i: 200, c: 120, d: 108 });
  near(r.selfConsumed, 338); near(r.load, 538); near(r.selfConsumptionRatio, 0.845);
  near(r.load, c.hybridBalance({ i: 200, gPv: 400, x: 50, c: 120, d: 108 }).load);
});
test('energySplit edge, hybrid: missing discharge is an error; S below zero is a misalignment error', () => {
  assert.ok(c.isError(c.energySplit({ g: 400, x: 50, i: 200, c: 120 })));
  assert.equal(c.energySplit({ g: 100, x: 0, i: 200, c: 300, d: 150 }).error, 'period_misalignment');
});
test('energySplit golden: G 400, X 150, I 200 -> S 250, L 450, ratio 0.625', () => {
  const r = c.energySplit({ g: 400, x: 150, i: 200 });
  near(r.selfConsumed, 250); near(r.load, 450); near(r.selfConsumptionRatio, 0.625);
});
test('energySplit edge: S < 0 returns an error object, not a number', () => {
  const r = c.energySplit({ g: 100, x: 150, i: 200 });
  assert.ok(c.isError(r)); assert.equal(r.error, 'period_misalignment');
});

// ---- money ----
test('importRate golden: 3000 / 300 kWh = 10 per kWh', () => near(c.importRate({ variableCharges: 3000, i: 300 }), 10));
test('importRate edge: zero import is an error', () => assert.ok(c.isError(c.importRate({ variableCharges: 3000, i: 0 }))));
test('savings golden: 250 x 10 + 150 x 5 = 3250', () => near(c.savings({ s: 250, rImport: 10, creditApplied: 150 * 5 }), 3250));
test('savings edge: negative self-consumption is an error', () => assert.ok(c.isError(c.savings({ s: -1, rImport: 10, creditApplied: 0 }))));
test('savings golden: solar used x buying rate + the credit applied', () => {
  near(c.savings({ s: 100, rImport: 12, creditApplied: 1200 }), 100 * 12 + 1200);
  assert.ok(c.isError(c.savings({ s: 100, rImport: 12, creditApplied: -1 })));
});

// ---- creditChain (A1, 3 Dec 2026). Worked example, made-up numbers: 9.70 per kWh is Meralco's September 2026 generation charge. ----
// Bill 1: 1 Mar to 1 Apr, 500 kWh sent, variable charges 1,200. Bill 2: 1 Apr to 1 May, 200 kWh, 4,000. Bill 3: 21 May to 21 Jun (20-day gap), 300 kWh, 3,000.
const chainRows = (extra = {}) => [
  { start: '2026-03-01', end: '2026-04-01', earned: 500 * 9.7, cap: 1200 },
  { start: '2026-04-01', end: '2026-05-01', earned: 200 * 9.7, cap: 4000, ...extra[1] },
  { start: '2026-05-21', end: '2026-06-21', earned: 300 * 9.7, cap: 3000, ...extra[2] },
];
test('creditChain golden: the credit that does not fit is banked, used on the next bill, and a gap breaks the chain', () => {
  const [a, b, d] = c.creditChain(chainRows());
  near(a.carriedIn, 0); near(a.applied, 1200); near(a.carriedOut, 3650); assert.equal(a.carryUnknown, false);
  near(b.carriedIn, 3650); near(b.available, 5590); near(b.applied, 4000); near(b.carriedOut, 1590); assert.equal(b.mismatch, null);
  near(d.carriedIn, 0); near(d.applied, 2910); near(d.carriedOut, 0); assert.equal(d.carryUnknown, true);
  near(a.applied + b.applied + d.applied, 1200 + 4000 + 2910);   // each peso counted once, in the bill that used it
});
test('creditChain: a carry-in the owner typed that matches raises no line; one that does not does, and overrides', () => {
  const ok = c.creditChain(chainRows({ 1: { ownerCarryIn: 3650 } }))[1];
  assert.equal(ok.mismatch, null); near(ok.carriedIn, 3650);
  const off = c.creditChain(chainRows({ 1: { ownerCarryIn: 2000 } }))[1];
  assert.deepEqual(off.mismatch, { entered: 2000, expected: 3650 }); near(off.carriedIn, 2000); near(off.applied, 3940); near(off.carriedOut, 0);
  // Within ROUND_PHP + 2%: 3,650 x 2% = 73, so 3,700 passes and 3,740 does not.
  assert.equal(c.creditChain(chainRows({ 1: { ownerCarryIn: 3700 } }))[1].mismatch, null);
  assert.ok(c.creditChain(chainRows({ 1: { ownerCarryIn: 3740 } }))[1].mismatch);
});
test('creditChain: after a gap the owner can type the carry-in, which clears the unknown flag', () => {
  const d = c.creditChain(chainRows({ 2: { ownerCarryIn: 1590 } }))[2];
  near(d.carriedIn, 1590); assert.equal(d.carryUnknown, false); assert.equal(d.mismatch, null); near(d.applied, 3000); near(d.carriedOut, 1500);
});
test('creditChain edge: an unusable bill breaks the chain; the first bill is never flagged unknown', () => {
  const rows = chainRows(); rows[1] = { ...rows[1], earned: NaN };
  const r = c.creditChain([{ ...rows[0], end: '2026-04-01' }, rows[1], { ...rows[2], start: '2026-05-01' }]);
  assert.equal(r[1].valid, false); assert.equal(r[2].carryUnknown, true); assert.equal(r[0].carryUnknown, false);
  assert.equal(c.creditChain([{ ...rows[0], ownerCarryIn: 500 }])[0].mismatch, null);   // nothing earlier to compare with
});
// ---- exportCredit (A2, 3 Dec 2026) ----
test('exportCredit golden: a printed credit that matches X x rate raises nothing and is the credit used', () => {
  const r = c.exportCredit({ x: 500, rExport: 9.7, printed: 4850 });
  near(r.earned, 4850); near(r.worked, 4850); assert.equal(r.mismatch, null);
  assert.equal(c.exportCredit({ x: 500, rExport: 9.7, printed: 4850.3 }).mismatch, null);   // inside ROUND_PHP
});
test('exportCredit edge: a printed credit that differs by more than ROUND_PHP + 2% is reported and still used', () => {
  const r = c.exportCredit({ x: 500, rExport: 9.7, printed: 4400 });
  near(r.earned, 4400); assert.deepEqual(r.mismatch, { printed: 4400, worked: 4850, rate: 9.7, x: 500 });
  assert.equal(c.exportCredit({ x: 500, rExport: 9.7, printed: 4850 - 97 }).mismatch, null);   // 2% of 4,850 is 97
  assert.ok(c.exportCredit({ x: 500, rExport: 9.7, printed: 4850 - 98 }).mismatch);
});
test('exportCredit edge: nothing printed is today\'s X x rate; bad input is an error', () => {
  near(c.exportCredit({ x: 500, rExport: 9.7, printed: NaN }).earned, 4850);
  assert.equal(c.exportCredit({ x: 500, rExport: 9.7, printed: NaN }).mismatch, null);
  assert.ok(c.isError(c.exportCredit({ x: -1, rExport: 9.7, printed: NaN })));
});
test('billDecode (A2): the credit the bill printed is the one taken off, and carried-in credit comes off first', () => {
  const d = c.billDecode({ importKwh: 300, exportKwh: 220, genRate: 9.7, varCharges: 3600, total: 2000, creditPrinted: 2000 });
  near(d.exportCredit, 2000); near(d.afterCredit, 1600);
  const e = c.billDecode({ importKwh: 300, exportKwh: 200, genRate: 9.7, varCharges: 4000, total: 400, creditIn: 3650 });
  near(e.afterCredit, 0); near(e.excess, 1590); assert.ok(e.flags.includes('credit_exceeds_variable'));
});

test('loadShiftValue golden: 11 - 5 = 6', () => near(c.loadShiftValue({ rImport: 11, rExport: 5 }), 6));
test('loadShiftValue edge: missing rate is an error', () => assert.ok(c.isError(c.loadShiftValue({ rImport: 11 }))));

// ---- billDecode ----
// Example only: generation charge 9.70 PHP/kWh is Meralco's September 2026 schedule (docs/SPEC.md); the rest is made up.
test('billDecode golden: 300 kWh in, 220 out at 9.70, 3600 variable, 2100 total', () => {
  const r = c.billDecode({ importKwh: 300, exportKwh: 220, genRate: 9.7, varCharges: 3600, total: 2100 });
  near(r.rImport, 12); near(r.exportCredit, 2134); near(r.afterCredit, 1466); near(r.other, 634);
  near(r.coverage, 2134 / 3600); near(r.exportGap, 2.3); assert.deepEqual(r.flags, []);
});
test('billDecode edge: credit above variable charges keeps other charges above zero and is flagged', () => {
  const r = c.billDecode({ importKwh: 100, exportKwh: 500, genRate: 9.7, varCharges: 1200, total: 400 });
  near(r.afterCredit, 0); near(r.other, 400); assert.ok(r.flags.includes('credit_exceeds_variable'));
  near(r.excess, 500 * 9.7 - 1200); assert.equal(r.noFixed, false);
});
test('billDecode edge: a total within rounding of the worked-out figure is not a mismatch; an exact match leaves nothing for fixed charges', () => {
  // 3600 - 2134 = 1466 left after credit
  const rounded = c.billDecode({ importKwh: 300, exportKwh: 220, genRate: 9.7, varCharges: 3600, total: 1465.7 });
  assert.deepEqual(rounded.flags, []); assert.equal(rounded.noFixed, true); near(rounded.excess, 0);
  const under = c.billDecode({ importKwh: 300, exportKwh: 220, genRate: 9.7, varCharges: 3600, total: 1465 });
  assert.ok(under.flags.includes('total_below_charges')); assert.equal(under.noFixed, false);
});
test('billDecode edge: total below the charges, generation rate above buying rate, bad input', () => {
  assert.ok(c.billDecode({ importKwh: 300, exportKwh: 0, genRate: 9.7, varCharges: 3600, total: 3000 }).flags.includes('total_below_charges'));
  assert.ok(c.billDecode({ importKwh: 300, exportKwh: 0, genRate: 15, varCharges: 3600, total: 3900 }).flags.includes('gen_above_buy'));
  assert.ok(c.isError(c.billDecode({ importKwh: 0, exportKwh: 0, genRate: 9.7, varCharges: 0, total: 0 })));
  assert.ok(c.isError(c.billDecode({ importKwh: 300, exportKwh: NaN, genRate: 9.7, varCharges: 3600, total: 2100 })));
});

// ---- promisedSavings, paybackYearsAtPace ----
test('promisedSavings golden: 365.25 days of a 3-year, 300000 promise is 100000', () => near(c.promisedSavings({ cost: 300000, years: 3, days: 365.25 }), 100000, 1e-6));
test('promisedSavings edge: zero years or negative days is an error', () => {
  assert.ok(c.isError(c.promisedSavings({ cost: 300000, years: 0, days: 10 }))); assert.ok(c.isError(c.promisedSavings({ cost: 300000, years: 3, days: -1 })));
});
test('paybackYearsAtPace golden: 12000 saved in 60 days against 350000 is about 5.9 years', () => {
  near(c.paybackYearsAtPace({ cost: 350000, saved: 12000, days: 60 }), 350000 / (200 * 365.25), 1e-9);
});
test('paybackYearsAtPace edge: no savings and no days are errors', () => {
  assert.equal(c.paybackYearsAtPace({ cost: 350000, saved: 0, days: 60 }).error, 'no_savings');
  assert.ok(c.isError(c.paybackYearsAtPace({ cost: 350000, saved: 100, days: 0 })));
});

// ---- degradation ----
const months = (year, pr) => Array.from({ length: 12 }, (_, m) => ({ year, month: m + 1, pr }));
test('degradation golden: Jan 0.80 to 0.796 is 0.5%/yr, within a 0.55% warranty', () => {
  const r = c.degradation([...months(2025, 0.8), { year: 2026, month: 1, pr: 0.796 }], 0.55);
  near(r.annualLossPct, 0.5, 1e-9); assert.equal(r.pairs, 1); assert.equal(r.exceedsWarranty, false);
});
test('degradation edge: null under 13 months, error on bad pr', () => {
  assert.equal(c.degradation(months(2025, 0.8)), null);
  assert.ok(c.isError(c.degradation([{ year: 2025, month: 1, pr: 0 }])));
});
// Ticket #45 (Fred, 14 Nov 2026). Two bills whose midpoints fall in the same month used to overwrite each other.
test('degradation edge: bills in the same month are averaged by days, not dropped', () => {
  const r = c.degradation([{ year: 2025, month: 3, pr: 0.80 }, { year: 2026, month: 3, pr: 0.60, days: 10 }, { year: 2026, month: 3, pr: 0.80, days: 30 }, { year: 2026, month: 4, pr: 0.8 }]);
  // March 2026 = (0.60 x 10 + 0.80 x 30) / 40 = 0.75, against 0.80 a year earlier: 6.25% down.
  assert.equal(r.pairs, 1); assert.ok(Math.abs(r.annualLossPct - 6.25) < 1e-9);
});
test('degradation edge: a pair needs both months from the same weather source', () => {
  const recs = [{ year: 2025, month: 1, pr: 0.80, source: 'both' }, { year: 2025, month: 2, pr: 0.80, source: 'nasa' }, { year: 2025, month: 3, pr: 0.80, source: 'nasa' },
    { year: 2026, month: 1, pr: 0.79, source: 'both' }, { year: 2026, month: 2, pr: 0.70, source: 'both' }, { year: 2026, month: 3, pr: 0.79, source: 'nasa' }];
  const r = c.degradation(recs);
  assert.equal(r.pairs, 2);   // January (both, both) and March (nasa, nasa); February mixes sources and is skipped
  assert.ok(Math.abs(r.annualLossPct - 1.25) < 1e-9);
});
test('degradation golden: the spread of the pair losses is returned', () => {
  const r = c.degradation([...months(2025, 0.8), { year: 2026, month: 1, pr: 0.78 }, { year: 2026, month: 2, pr: 0.80 }, { year: 2026, month: 3, pr: 0.784 }]);
  assert.equal(r.pairs, 3); assert.ok(Math.abs(r.minLossPct - 0) < 1e-9); assert.ok(Math.abs(r.maxLossPct - 2.5) < 1e-9);
});
test('degradation edge: loss above warranty is flagged', () => {
  const r = c.degradation([...months(2025, 0.8), { year: 2026, month: 1, pr: 0.78 }], 1.0);
  near(r.annualLossPct, 2.5); assert.equal(r.exceedsWarranty, true);
});

// ---- hybridBalance, batteryValue ----
test('hybridBalance golden: I 100, PV 400, X 50, C 120, D 108 -> L 438, RTE 0.9', () => {
  const r = c.hybridBalance({ i: 100, gPv: 400, x: 50, c: 120, d: 108 });
  near(r.load, 438); near(r.roundTripEfficiency, 0.9); assert.deepEqual(r.flags, []);
});
test('hybridBalance edge: C above PV surplus raises grid_charging; zero C gives null RTE; negative load is an error', () => {
  assert.deepEqual(c.hybridBalance({ i: 100, gPv: 400, x: 50, c: 360, d: 300 }).flags, ['grid_charging']);
  assert.equal(c.hybridBalance({ i: 100, gPv: 400, x: 50, c: 0, d: 0 }).roundTripEfficiency, null);
  assert.ok(c.isError(c.hybridBalance({ i: 0, gPv: 100, x: 0, c: 150, d: 0 })));
});
test('batteryValue golden: 108 x (11 - 5) = 648', () => near(c.batteryValue({ d: 108, rImport: 11, rExport: 5 }), 648));
test('batteryValue edge: negative discharge is an error', () => assert.ok(c.isError(c.batteryValue({ d: -1, rImport: 11, rExport: 5 }))));

// ---- efficiencyDrop ----
test('efficiencyDrop golden: two bills 5+ points under the first-3 average are flagged', () => {
  const r = c.efficiencyDrop([0.9, 0.9, 0.9, 0.84, 0.83]);
  near(r.baseline, 0.9); near(r.latest, 0.835); near(r.dropPoints, 0.065); assert.equal(r.flagged, true);
});
test('efficiencyDrop edge: one low bill, exactly 5 points, and under 5 valid bills', () => {
  assert.equal(c.efficiencyDrop([0.9, 0.9, 0.9, 0.9, 0.8]).flagged, false);      // only the latest is low
  assert.equal(c.efficiencyDrop([0.9, 0.9, 0.9, 0.85, 0.85]).flagged, true);     // exactly 5 points counts
  assert.equal(c.efficiencyDrop([0.9, 0.9, 0.9, 0.86, 0.86]).flagged, false);    // 4 points does not
  assert.equal(c.efficiencyDrop([0.9, 0.9, 0.9, 0.8]), null);
  assert.equal(c.efficiencyDrop([0.9, null, 0.9, 0.9, null, 0.8, 0.8]).flagged, true);   // gaps are skipped
  assert.ok(c.isError(c.efficiencyDrop('x')));
});

// ---- loadCheck ----
test('loadCheck golden: implied 438 against app 440 is -2 kWh, -0.45%', () => {
  const r = c.loadCheck({ implied: 438, app: 440 }); near(r.gapKwh, -2); near(r.gapPct, -0.4545, 1e-3);
});
test('loadCheck edge: zero or missing app load is an error', () => {
  assert.ok(c.isError(c.loadCheck({ implied: 438, app: 0 }))); assert.ok(c.isError(c.loadCheck({ implied: 438, app: NaN })));
});

// ---- sanityFlags ----
test('sanityFlags golden: DC/AC 1.4, no export after activation, outage', () => {
  assert.deepEqual(c.sanityFlags({ kWp: 7, acKw: 5, exportKwh: 0, netMeteringActive: true, outageHours: 3 }), ['clipping', 'no_export_after_activation', 'outage']);
});
test('sanityFlags edge: DC/AC exactly 1.3, zero export before activation, no outage raise nothing', () => {
  assert.deepEqual(c.sanityFlags({ kWp: 6.5, acKw: 5, exportKwh: 0, netMeteringActive: false, outageHours: 0 }), []);
});

// ---- isError ----
test('isError golden and edge', () => {
  assert.equal(c.isError({ error: 'x', message: 'y' }), true);
  assert.equal(c.isError(0), false); assert.equal(c.isError(null), false); assert.equal(c.isError([]), false);
});

test('billGaps golden: a skipped month between two bills is one gap, in date order whatever the entry order', () => {
  const g = c.billGaps([{ start: '2026-09-01', end: '2026-10-01' }, { start: '2026-07-01', end: '2026-08-01' }]);
  assert.equal(g.length, 1); assert.equal(g[0].from, '2026-08-01'); assert.equal(g[0].to, '2026-09-01'); near(g[0].days, 31);
});
test('billGaps edge: back-to-back bills, a slip within 7 days, and undated bills make no gap', () => {
  assert.deepEqual(c.billGaps([{ start: '2026-07-01', end: '2026-08-01' }, { start: '2026-08-01', end: '2026-09-01' }]), []);
  assert.deepEqual(c.billGaps([{ start: '2026-07-01', end: '2026-08-01' }, { start: '2026-08-06', end: '2026-09-05' }]), []);
  assert.deepEqual(c.billGaps([{ start: '2026-07-01', end: '2026-08-01' }, { start: '', end: '' }]), []);
});

test('billCharges golden: amounts and per-kWh rates give the same generation charge and variable charges', () => {
  // 300 kWh bought at 9.70 per kWh generation (Meralco, Sep 2026) and 12.00 per kWh variable charges.
  const a = c.billCharges({ unit: 'amount', i: 300, genAmount: 2910, varCharges: 3600 });
  const r = c.billCharges({ unit: 'rate', i: 300, genRate: 9.7, varRate: 12 });
  assert.ok(Math.abs(a.genRate - 9.7) < 1e-9); assert.equal(a.varCharges, 3600);
  assert.equal(r.genRate, 9.7); assert.equal(r.varCharges, 3600);
});
test('billCharges edge: no imported kWh leaves the derived number missing, not zero or infinite', () => {
  assert.ok(Number.isNaN(c.billCharges({ unit: 'amount', i: 0, genAmount: 0, varCharges: 0 }).genRate));
  assert.ok(Number.isNaN(c.billCharges({ unit: 'amount', i: NaN, genAmount: 2910, varCharges: 3600 }).genRate));
  assert.ok(Number.isNaN(c.billCharges({ unit: 'rate', i: NaN, genRate: 9.7, varRate: 12 }).varCharges));
  assert.ok(Number.isNaN(c.billCharges({ unit: 'rate', i: 300, genRate: 9.7, varRate: NaN }).varCharges));
});

// ---- Trust fixes, 31 Oct 2026 (pre-launch audit M-4, M-8, M-9) ----
test('energySplit golden, hybrid (M-9): export above PV yield is fine when battery discharge covers it', () => {
  const r = c.energySplit({ g: 300, x: 320, i: 100, c: 50, d: 100 });
  assert.equal(r.error, undefined); near(r.selfConsumed, 30); near(r.load, 130);
});
test('energySplit edge (M-9): on-grid export above generation is still a misalignment error', () => {
  assert.equal(c.energySplit({ g: 300, x: 320, i: 100 }).error, 'period_misalignment');
});
test('prTooLow golden (M-8): below 0.30 points at a wrong figure; 0.30 itself and non-numbers do not', () => {
  assert.equal(c.PR_PLAUSIBLE_MIN, 0.30);
  assert.equal(c.prTooLow(0.29), true); assert.equal(c.prTooLow(0), true);
  assert.equal(c.prTooLow(0.30), false); assert.equal(c.prTooLow(0.55), false); assert.equal(c.prTooLow(NaN), false);
});

// ---- Quote check (ticket #49) ----
test('expectedYear golden: monthly table at PR 0.75 matches poaPeriod for whole calendar months', () => {
  const ghi = [4.8, 5.4, 6.1, 6.5, 6.0, 5.2, 4.9, 4.8, 4.9, 4.8, 4.6, 4.3], dif = ghi.map((g) => g * 0.42);
  const y = c.expectedYear({ kWp: 5, tilt: 10, azimuth: 0, lat: 10.3, ghi, dif });
  assert.equal(y.months.length, 12);
  const mar = c.poaPeriod({ ghi, dif, tilt: 10, azimuth: 0, lat: 10.3, start: '2026-03-01', end: '2026-04-01' });
  near(y.months[2].hPoa, mar.hPoa, 1e-9); near(y.months[2].expectedKwh, 5 * mar.hPoa * 0.75, 1e-9);
  near(y.months[2].lowKwh, 5 * mar.hPoa * c.PR_BANDS.amberDry, 1e-9); near(y.months[6].lowKwh, 5 * y.months[6].hPoa * c.PR_BANDS.amberWet, 1e-9);
  near(y.totalKwh, y.months.reduce((t, m) => t + m.expectedKwh, 0), 1e-9); near(y.specificYield, y.totalKwh / 5, 1e-9);
});
test('expectedYear edge: flat panels get GHI, and bad input is an error', () => {
  const ghi = Array(12).fill(5), dif = Array(12).fill(2), y = c.expectedYear({ kWp: 1, tilt: 0, azimuth: 0, lat: 14.6, ghi, dif });
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  y.months.forEach((m, k) => near(m.hPoa / (5 * days[k]), 1, 0.001));
  assert.ok(c.isError(c.expectedYear({ kWp: 0, tilt: 10, azimuth: 0, lat: 14.6, ghi, dif })));
  assert.ok(c.isError(c.expectedYear({ kWp: 5, tilt: 10, azimuth: 0, lat: 14.6, ghi: [1], dif })));
});
test('impliedPr golden and edge: promised kWh over the sun the panels get', () => {
  near(c.impliedPr({ promisedKwhYear: 7500, kWp: 5, hPoaYear: 2000 }), 0.75);
  assert.ok(c.prTooHigh(c.impliedPr({ promisedKwhYear: 9500, kWp: 5, hPoaYear: 2000 })));
  assert.ok(c.isError(c.impliedPr({ promisedKwhYear: 0, kWp: 5, hPoaYear: 2000 })));
});

// ---- entryWarnings (B3, Fred, 3 Dec 2026): soft display checks, tested at each edge ----
const W = (o) => c.entryWarnings({ kWp: 5, days: 30, solarKwh: 500, exportKwh: 100, hybrid: false, exportRate: 9.7, importKwh: 300, varCharges: 3600, ...o }).map((x) => x.id);
test('entryWarnings golden: a normal bill raises nothing', () => assert.deepEqual(W({}), []));
test('entryWarnings edge: solar above 6 x kWp x days warns, at the edge it does not', () => {
  assert.deepEqual(W({ solarKwh: 900, exportKwh: 0 }), []);            // 6 x 5 x 30 = 900
  assert.deepEqual(W({ solarKwh: 900.5, exportKwh: 0 }), ['solar_high']);
  assert.equal(c.entryWarnings({ kWp: 5, days: 30, solarKwh: 900.5 })[0].days, 30);
});
test('entryWarnings edge: solar below 1 x kWp x days warns when above zero, at the edge it does not', () => {
  assert.deepEqual(W({ solarKwh: 150, exportKwh: 0 }), []);            // 1 x 5 x 30 = 150
  assert.deepEqual(W({ solarKwh: 149, exportKwh: 0 }), ['solar_low']);
  assert.deepEqual(W({ solarKwh: 0, exportKwh: 0 }), []);
});
test('entryWarnings edge: kWh sent above solar kWh warns on an on-grid system only', () => {
  assert.deepEqual(W({ solarKwh: 500, exportKwh: 500 }), []);
  assert.deepEqual(W({ solarKwh: 500, exportKwh: 501 }), ['export_above_solar']);
  assert.deepEqual(W({ solarKwh: 500, exportKwh: 501, hybrid: true }), []);
});
test('entryWarnings edge: an export rate outside 4 to 15 warns, the edges do not', () => {
  for (const r of [4, 15]) assert.deepEqual(W({ exportRate: r }), []);
  for (const r of [3.99, 15.01, 2910]) assert.deepEqual(W({ exportRate: r }), ['rate_unusual']);
  assert.deepEqual(W({ exportRate: 0 }), []);   // empty or zero is not an "unusual rate"
});
test('entryWarnings edge: variable charges per kWh bought outside 6 to 20 warn, the edges do not', () => {
  assert.deepEqual(W({ varCharges: 1800 }), []);     // 6.00
  assert.deepEqual(W({ varCharges: 6000 }), []);     // 20.00
  assert.deepEqual(W({ varCharges: 1799 }), ['var_rate_unusual']);
  assert.deepEqual(W({ varCharges: 6001 }), ['var_rate_unusual']);
  near(c.entryWarnings({ importKwh: 300, varCharges: 9000 })[0].rate, 30);
});
test('entryWarnings edge: missing numbers are skipped, not warned about', () => {
  assert.deepEqual(c.entryWarnings({}), []);
  assert.deepEqual(c.entryWarnings({ kWp: 5, days: NaN, solarKwh: 1e6 }), []);
});

// ---- The expectation gap (C, Fred, 3 Dec 2026) ----
test('selfUseNudge golden: above 40% of solar sent, a kWh moved is worth r_import - r_export; at 40% or below it is silent', () => {
  const n = c.selfUseNudge({ g: 500, x: 250, rImport: 12, rExport: 9.7 });
  near(n.shift, 2.3); near(n.exportShare, 0.5);
  assert.equal(c.selfUseNudge({ g: 500, x: 200, rImport: 12, rExport: 9.7 }), null);    // exactly 40%
  assert.ok(c.selfUseNudge({ g: 500, x: 201, rImport: 12, rExport: 9.7 }));
  assert.equal(c.selfUseNudge({ g: 500, x: 300, rImport: 9, rExport: 9.7 }), null);     // nothing to gain, so nothing to say
  assert.equal(c.selfUseNudge({ g: 0, x: 0, rImport: 12, rExport: 9.7 }), null);
});
test('appBillGap golden: more than 10% apart is reported, 10% or less is not', () => {
  assert.equal(c.appBillGap({ appKwh: 220, billKwh: 200 }), null);     // exactly 10%
  near(c.appBillGap({ appKwh: 221, billKwh: 200 }).gapPct, 10.5);
  near(c.appBillGap({ appKwh: 150, billKwh: 200 }).gapPct, -25);
  assert.equal(c.appBillGap({ appKwh: NaN, billKwh: 200 }), null);
  assert.equal(c.appBillGap({ appKwh: 50, billKwh: 0 }), null);
});
test('whatMoved golden: the figure with the biggest relative change since the last bill', () => {
  const before = { rImport: 12, rExport: 9.7, other: 130 };
  assert.deepEqual(c.whatMoved({ rImport: 12.1, rExport: 9.7, other: 190 }, before), { key: 'other', from: 130, to: 190 });
  assert.equal(c.whatMoved({ rImport: 13.5, rExport: 9.6, other: 131 }, before).key, 'rImport');
  assert.equal(c.whatMoved({ ...before }, before), null);
  assert.equal(c.whatMoved(before, null), null);
  assert.equal(c.whatMoved({ rImport: 12, rExport: 9.7, other: NaN }, before), null);
});

// ---- T2 (Fred, 4 Dec 2026): Himawari day totals rebuilt from hourly data ----
// Since 1 Jan 2026 the satellite's hourly series has null hours near sunrise and sunset at some points, and the API's
// daily sum is null for the whole day if any hour is. SCND now sums the hours itself and scales a day with a few null hours
// by the typical share of daily sun those hours carry (docs/satellite-gap-spike-2026-12-03.md).
const iso = (d, h) => `${d}T${String(h).padStart(2, '0')}:00`;
// A clear-sky-like day shape, W/m2 by local hour: zero at night, peak at noon.
const SHAPE = Array.from({ length: 24 }, (_, h) => (h < 6 || h > 18 ? 0 : Math.round(1000 * Math.sin(Math.PI * (h - 5.5) / 13.5))));
const dayOf = (date, scale = 1, nulls = []) => Object.fromEntries(SHAPE.map((v, h) => [iso(date, h), nulls.includes(h) ? null : v * scale]));
const shapeKwh = SHAPE.reduce((a, v) => a + v, 0) / 1000;

test('hourly fill: constants are the ones the spike tested', () => {
  assert.deepEqual(c.HOURLY_FILL, { maxDaylightNulls: 4, minValidShare: 0.7, dayFrom: 6, dayTo: 18 });
});
test('hourly fill golden: a complete day is the plain sum of its hours, in kWh/m2', () => {
  const h = { ...dayOf('2024-01-10'), ...dayOf('2026-01-10', 0.8) };
  const d = c.dailyFromHourly(h, c.hourProfile(h));
  near(d['2024-01-10'], shapeKwh, 1e-9);
  near(d['2026-01-10'], 0.8 * shapeKwh, 1e-9);
});
test('hourly fill golden: null hours at sunrise and sunset are filled by their typical share, exactly for a typical shape', () => {
  const h = { ...dayOf('2024-01-10'), ...dayOf('2025-01-10'), ...dayOf('2026-01-12', 0.7, [6, 7, 18, 19]) };
  const d = c.dailyFromHourly(h, c.hourProfile(h));
  near(d['2026-01-12'], 0.7 * shapeKwh, 1e-9);
});
test('hourly fill: more than 4 null daylight hours, or valid hours under 70% of a typical day, gives no total', () => {
  const h = { ...dayOf('2024-03-01'), ...dayOf('2026-03-02', 1, [6, 7, 8, 17, 18]), ...dayOf('2026-03-03', 1, [10, 11, 12, 13]) };
  const p = c.hourProfile(h), d = c.dailyFromHourly(h, p);
  assert.equal(d['2026-03-02'], null);   // 5 daylight hours null
  const share = [10, 11, 12, 13].reduce((a, k) => a + p[2][k], 0);
  assert.ok(share > 0.3, `midday share ${share}`);
  assert.equal(d['2026-03-03'], null);   // 4 hours, but they carry over 30% of the day
});
test('hourly fill: null hours at night do not count against the cap, and an hour missing from the series counts as null', () => {
  const night = dayOf('2026-01-14', 1, [0, 1, 2, 3, 4, 20, 21, 22, 23]);
  const short = dayOf('2026-01-15'); delete short[iso('2026-01-15', 7)];
  const h = { ...dayOf('2024-01-10'), ...night, ...short };
  const d = c.dailyFromHourly(h, c.hourProfile(h));
  near(d['2026-01-14'], shapeKwh, 1e-9);
  near(d['2026-01-15'], shapeKwh, 1e-9);   // hour 7 missing, filled from the typical share
});
test('hourly fill: the typical profile uses only complete days in the 2020 to 2025 baseline', () => {
  const odd = Object.fromEntries(Object.entries(dayOf('2026-01-20')).map(([k, v]) => [k, Number(k.slice(11, 13)) === 12 ? v * 3 : v]));
  const p = c.hourProfile({ ...dayOf('2024-01-10'), ...odd, ...dayOf('2025-01-11', 1, [7]) });
  near(p[0].reduce((a, v) => a + v, 0), 1, 1e-12);
  near(p[0][12], SHAPE[12] / (shapeKwh * 1000), 1e-12);   // 2026 and the day with a null are left out
  assert.equal(p[5], null);   // no complete June day: no profile for June
});
test('hourly fill: with no profile for that month, only complete days get a total', () => {
  const h = { ...dayOf('2026-06-01'), ...dayOf('2026-06-02', 1, [6]) };
  const d = c.dailyFromHourly(h, c.hourProfile(h));
  near(d['2026-06-01'], shapeKwh, 1e-9);
  assert.equal(d['2026-06-02'], null);
});
test('hourly fill: junk in, error out', () => {
  assert.ok(c.isError(c.dailyFromHourly(null, [])));
  assert.ok(c.isError(c.dailyFromHourly({}, null)));
  assert.deepEqual(c.hourProfile({}), Array(12).fill(null));
});
test('hourly fill on real data: Manila, January, sunrise and sunset hours blanked, monthly mean within 1% of the true one', () => {
  const fx = JSON.parse(readFileSync(new URL('./fixtures-himawari-manila-jan.json', import.meta.url), 'utf8')).hourly;
  const truth = c.dailyFromHourly(fx, c.hourProfile(fx));
  const masked = Object.fromEntries(Object.entries(fx).map(([k, v]) => [k, k.startsWith('2025') && [6, 7, 18, 19].includes(Number(k.slice(11, 13))) ? null : v]));
  const est = c.dailyFromHourly(masked, c.hourProfile(fx));
  const days = Object.keys(truth).filter((d) => d.startsWith('2025-01'));
  assert.equal(days.length, 31);
  assert.ok(days.every((d) => Number.isFinite(est[d])), 'every masked day still gets a total');
  const mean = (o) => days.reduce((a, d) => a + o[d], 0) / days.length;
  const bias = mean(est) / mean(truth) - 1;
  assert.ok(Math.abs(bias) < 0.01, `monthly bias ${(bias * 100).toFixed(2)}%`);
  const worst = Math.max(...days.map((d) => Math.abs(est[d] / truth[d] - 1)));
  assert.ok(worst < 0.06, `worst day ${(worst * 100).toFixed(1)}%`);
});
