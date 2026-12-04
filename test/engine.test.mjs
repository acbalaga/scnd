// Engine: per-bill results and cross-bill summaries (ticket #44). Real typical-year sun at Cebu from the grid file;
// bill kWh are set from a target PR so each case is easy to read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as e from '../public/js/engine.js';
import * as calc from '../public/js/calc.js';
import { lookup } from '../public/js/grid.js';

const grid = JSON.parse(readFileSync(new URL('../public/data/ph-grid.json', import.meta.url), 'utf8'));
const climate = lookup(grid, 10.3, 123.9);
const setup = { lat: 10.3, lon: 123.9, kWp: 5, acKw: 5, tilt: 10, azimuth: 0, commissioned: '', hybrid: false, netMetering: false, cost: '', promisedYears: '', warrantyPct: '', batteryCost: '' };
const sun = (start, end, s = setup) => calc.poaPeriod({ ghi: climate.ghi, dif: climate.dif, tilt: s.tilt, azimuth: s.azimuth, lat: s.lat, start, end }).hPoa;
let id = 1;
// A bill at a target PR. money: true adds import, export and charges so savings can be worked out.
const bill = (start, end, pr, { money = true, s = setup, ...extra } = {}) => ({
  id: id++, start, end, chargeUnit: 'amount', inverterKwh: Math.round(pr * s.kWp * sun(start, end, s) * 100) / 100,
  ...(money ? { importKwh: 300, exportKwh: 100, genAmount: 2910, varCharges: 3600, total: 1500 } : {}), ...extra,
});
const run = (bills, s = setup, weather = null) => e.buildModel({ setup: s, climate, ready: true, weather, bills });
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('engine golden: a bill at PR 0.80 reads green against a typical year, with savings worked out from the bill', () => {
  const b = bill('2026-03-01', '2026-04-01', 0.80), r = run([b]).results.get(b.id);
  near(r.pr, 0.80, 0.001); assert.equal(r.band, 'green'); assert.equal(r.basis, 'typical');
  near(r.rImport, 12); assert.ok(r.savings > 0);
  near(r.expectedKwh, 5 * r.hPoa * calc.PR_BANDS.green);
});

test('engine edge: not ready, or a bill without both dates, has no result', () => {
  const b = bill('2026-03-01', '2026-04-01', 0.8);
  assert.equal(e.buildModel({ setup, climate, ready: false, weather: null, bills: [b] }).results.get(b.id), null);
  const d = { ...b, id: id++, end: '' };
  assert.equal(run([d]).results.get(d.id), null);
});

test('engine edge: a bill that ends before the switch-on month gets a flag and no PR', () => {
  const b = bill('2026-01-01', '2026-02-01', 0.8), r = run([b], { ...setup, commissioned: '2026-03' }).results.get(b.id);
  assert.deepEqual(r.flags, ['before_commissioning']); assert.equal(r.pr, null);
});

test('engine edge: a minus sign names the field and gives no PR', () => {
  const b = bill('2026-03-01', '2026-04-01', 0.8, { exportKwh: -5 }), r = run([b]).results.get(b.id);
  assert.equal(r.pr, null); assert.match(r.errors[0], /sent to the grid/);
});

test('engine edge: PR above 0.90 or below 0.30 reads "check", and a check-low bill is never red', () => {
  const hi = bill('2026-03-01', '2026-04-01', 0.95), lo = bill('2026-04-01', '2026-05-01', 0.10);
  const m = run([hi, lo]);
  assert.equal(m.results.get(hi.id).band, 'check'); assert.equal(m.results.get(hi.id).checkLow, undefined);
  assert.equal(m.results.get(lo.id).band, 'check'); assert.equal(m.results.get(lo.id).checkLow, true);
  assert.equal(m.red.size, 0);
});

test('engine edge: overlap of one day is a reading-date slip; two days is flagged on the later bill', () => {
  const a = bill('2026-03-01', '2026-04-02', 0.8), b1 = bill('2026-04-01', '2026-05-01', 0.8);
  assert.ok(!run([a, b1]).results.get(b1.id).flags.includes('overlap'));
  const c = bill('2026-03-01', '2026-04-03', 0.8), b2 = bill('2026-04-01', '2026-05-01', 0.8), m = run([c, b2]);
  assert.ok(m.results.get(b2.id).flags.includes('overlap')); assert.ok(!m.results.get(c.id).flags.includes('overlap'));
});

test('engine golden: two red bills in a row raise the flag on the second; a 40-day gap breaks the run', () => {
  const a = bill('2026-06-01', '2026-07-01', 0.55), b = bill('2026-07-01', '2026-08-01', 0.55);
  const m = run([b, a]);   // list order does not matter: runs are by date
  assert.deepEqual([...m.red], [b.id]);
  const c = bill('2026-06-01', '2026-07-01', 0.55), d = bill('2026-08-10', '2026-09-10', 0.55);
  assert.equal(run([c, d]).red.size, 0);
});

test('engine edge: a hybrid bill without battery numbers has PR but no savings', () => {
  const hs = { ...setup, hybrid: true }, b = bill('2026-03-01', '2026-04-01', 0.8, { s: hs }), r = run([b], hs).results.get(b.id);
  assert.ok(r.pr > 0); assert.equal(r.split, null); assert.equal(r.savings, null);
  const full = bill('2026-04-01', '2026-05-01', 0.8, { s: hs, chargeKwh: 150, dischargeKwh: 135 }), rf = run([full], hs).results.get(full.id);
  assert.ok(rf.savings > 0); near(rf.hybrid.roundTripEfficiency, 0.9);
});

test('engine golden: first and last answered bills are list indices', () => {
  const blank = { id: id++, start: '2026-01-01', end: '2026-02-01', chargeUnit: 'amount' };
  const m = run([blank, bill('2026-02-01', '2026-03-01', 0.8), bill('2026-03-01', '2026-04-01', 0.8), { ...blank, id: id++ }]);
  assert.equal(m.firstAnswered, 1); assert.equal(m.lastAnswered, 2);
});

test('engine edge: the savings curve and the chart start on the first bill with savings, not the first dated bill', () => {
  const noMoney = bill('2026-01-01', '2026-02-01', 0.8, { money: false }), b = bill('2026-02-01', '2026-03-01', 0.8), c = bill('2026-03-01', '2026-04-01', 0.8);
  const bills = [noMoney, b, c], m = run(bills), resultOf = (x) => m.results.get(x.id);
  assert.equal(e.savingsStart(bills, resultOf), '2026-02-01');
  const cum = e.cumulativeSavings(bills, resultOf);
  assert.equal(cum.length, 2); near(cum[0].day, 28); near(cum[1].day, 59);
  near(cum[1].saved, resultOf(b).savings + resultOf(c).savings);
});

test('engine golden: payback pace, promised line and the early-season tag', () => {
  const ps = { ...setup, cost: 365250, promisedYears: 5 };
  near(e.promisedPerDay(ps), 200);
  assert.equal(e.promisedPerDay(setup), null);
  const bills = [bill('2026-06-01', '2026-07-01', 0.8), bill('2026-07-01', '2026-08-01', 0.8)], m = run(bills, ps), resultOf = (x) => m.results.get(x.id);
  const cum = e.cumulativeSavings(bills, resultOf), t = e.paybackStats({ setup: ps, cumulative: cum, bills, resultOf, minDays: 360 });
  near(t.days, 61); near(t.promised, 200 * 61); assert.equal(t.early, true); assert.equal(t.season, 'wet');
  near(t.gapPct, (t.saved / t.promised - 1) * 100);
  assert.equal(e.paybackStats({ setup: ps, cumulative: [], bills, resultOf, minDays: 360 }), null);
});

// A1 worked example through the engine: 500 kWh sent at 9.70 (2,910 per 300 kWh bought is 9.70) against 1,200 of variable charges.
const creditBills = (extra = {}) => [
  bill('2026-03-01', '2026-04-01', 0.8, { exportKwh: 500, genAmount: 2910, varCharges: 1200 }),
  bill('2026-04-01', '2026-05-01', 0.8, { exportKwh: 200, genAmount: 2910, varCharges: 4000, ...extra[1] }),
  bill('2026-05-21', '2026-06-21', 0.8, { exportKwh: 300, genAmount: 2910, varCharges: 3000, ...extra[2] }),
];
test('engine golden (A1): credit rolls over, is counted once, and the unused rest shows as banked', () => {
  const bills = creditBills().slice(0, 2), m = run(bills), r = (x) => m.results.get(x.id);
  near(r(bills[0]).credit.carriedOut, 500 * 9.7 - 1200); near(r(bills[1]).credit.carriedIn, 3650); near(r(bills[1]).credit.carriedOut, 1590);
  near(r(bills[1]).savings, r(bills[1]).split.selfConsumed * 4000 / 300 + 4000);
  near(e.creditBanked(bills, r), 1590);
  const cum = e.cumulativeSavings(bills, r);
  near(cum[1].saved, r(bills[0]).savings + r(bills[1]).savings + 1590);   // banked credit counts in saved so far
  const ps = { ...setup, cost: 100000, promisedYears: 5 }, t = e.paybackStats({ setup: ps, cumulative: cum, bills, resultOf: r, minDays: 360 });
  near(t.banked, 1590); near(t.saved, cum[1].saved);
});
test('engine edge (A1): after a gap the carry-in is unknown unless the owner types it; the banked line follows the latest bill', () => {
  const bills = creditBills(), m = run(bills), r = (x) => m.results.get(x.id);
  assert.equal(r(bills[2]).credit.carryUnknown, true); near(r(bills[2]).credit.carriedIn, 0); near(e.creditBanked(bills, r), 0);
  const typed = creditBills({ 2: { creditIn: 1590 } }), mt = run(typed), rt = (x) => mt.results.get(x.id);
  assert.equal(rt(typed[2]).credit.carryUnknown, false); near(e.creditBanked(typed, rt), 1500);
});
test('engine edge (A1): a bill typed with a carry-in that differs from the worked-out one carries the mismatch', () => {
  const bills = creditBills({ 1: { creditIn: 2000 } }), m = run(bills), r = (x) => m.results.get(x.id);
  assert.deepEqual(r(bills[1]).credit.mismatch, { entered: 2000, expected: 3650 }); near(r(bills[1]).credit.carriedIn, 2000);
  const same = creditBills({ 1: { creditIn: 3650 } }), ms = run(same);
  assert.equal(ms.results.get(same[1].id).credit.mismatch, null);
});
test('engine edge (A1): a bill with no credit data on its own has no credit and no savings; an older save without the field is the same as blank', () => {
  const b = bill('2026-03-01', '2026-04-01', 0.8, { money: false }), r = run([b]).results.get(b.id);
  assert.equal(r.credit, undefined); assert.equal(r.savings, null);
  const old = bill('2026-03-01', '2026-04-01', 0.8), m = run([old]).results.get(old.id);
  assert.ok(m.savings > 0); assert.equal(m.credit.carryUnknown, false);
});

test('engine golden (A2): the credit the bill printed is used as earned; a mismatch is reported; blank is today\'s behaviour', () => {
  const same = bill('2026-03-01', '2026-04-01', 0.8, { exportKwh: 500, genAmount: 2910, varCharges: 1200, creditBill: 4850 }), ms = run([same]).results.get(same.id);
  assert.equal(ms.creditMismatch, null); near(ms.credit.earned, 4850);
  const off = bill('2026-03-01', '2026-04-01', 0.8, { exportKwh: 500, genAmount: 2910, varCharges: 1200, creditBill: -4400 }), mo = run([off]).results.get(off.id);   // a minus sign is read as the amount
  assert.deepEqual(mo.creditMismatch, { printed: 4400, worked: 4850, rate: 9.7, x: 500 }); near(mo.credit.earned, 4400); near(mo.credit.carriedOut, 3200);
  const blank = bill('2026-03-01', '2026-04-01', 0.8, { exportKwh: 500, genAmount: 2910, varCharges: 1200, creditBill: '' }), mb = run([blank]).results.get(blank.id);
  assert.equal(mb.creditMismatch, null); near(mb.credit.earned, 4850); assert.deepEqual(mb.errors, []);
});

test('engine golden (C1): the three figures come from the bill, and the one that moved most is named', () => {
  const bills = [bill('2026-03-01', '2026-04-01', 0.8, { exportKwh: 100, genAmount: 2910, varCharges: 3600, total: 3000 }), bill('2026-04-01', '2026-05-01', 0.8, { exportKwh: 100, genAmount: 2910, varCharges: 3600, total: 3400 })];
  const m = run(bills), resultOf = (x) => m.results.get(x.id);
  const first = e.expectationGap({ bill: bills[0], bills, resultOf }), second = e.expectationGap({ bill: bills[1], bills, resultOf });
  near(first.rImport, 12); near(first.rExport, 9.7);
  near(first.other, 3000 - (3600 - 970)); assert.equal(first.moved, null);          // no bill before it
  assert.equal(second.moved.key, 'other'); near(second.moved.from, 3000 - 2630); near(second.moved.to, 3400 - 2630);
});
test('engine edge (C1): without the total there is no "other"; without savings there is no card; after a gap nothing moved', () => {
  const b = bill('2026-03-01', '2026-04-01', 0.8, { total: '' }), m = run([b]);
  assert.ok(Number.isNaN(e.expectationGap({ bill: b, bills: [b], resultOf: (x) => m.results.get(x.id) }).other));
  const n = bill('2026-03-01', '2026-04-01', 0.8, { money: false }), mn = run([n]);
  assert.equal(e.expectationGap({ bill: n, bills: [n], resultOf: (x) => mn.results.get(x.id) }), null);
  const g = [bill('2026-03-01', '2026-04-01', 0.8), bill('2026-05-01', '2026-06-01', 0.8, { total: 3000 })], mg = run(g);
  assert.equal(e.expectationGap({ bill: g[1], bills: g, resultOf: (x) => mg.results.get(x.id) }).moved, null);
});

test('engine golden: battery total and efficiency trend are hybrid only', () => {
  const hs = { ...setup, hybrid: true, batteryCost: 200000 };
  const bills = ['01', '02', '03', '04', '05'].map((mm, k) => bill(`2026-${mm}-01`, `2026-${String(k + 2).padStart(2, '0')}-01`, 0.8, { s: hs, chargeKwh: 100, dischargeKwh: [92, 92, 92, 85, 85][k] }));
  const m = run(bills, hs), resultOf = (x) => m.results.get(x.id);
  const t = e.batteryTotalFor({ setup: hs, bills, resultOf });
  assert.equal(t.bills, 5); assert.equal(t.cost, 200000); assert.ok(t.earned > 0);
  assert.equal(e.efficiencyFor({ setup: hs, bills, resultOf }).flagged, true);
  assert.equal(e.batteryTotalFor({ setup, bills, resultOf }), null);
  assert.equal(e.efficiencyFor({ setup, bills, resultOf }), null);
});

test('engine golden: the weather check adjusts PR; a degradation record skips a rejected weather index', () => {
  // Synthetic daily data: both sources read 10% below their baseline in March 2026, so the index is 0.90.
  const daily = (f) => { const o = {}; for (let t = Date.parse('2020-01-01'); t < Date.parse('2026-04-01'); t += 86400000) { const d = new Date(t).toISOString().slice(0, 10); o[d] = d >= '2026-03-01' ? 5 * f : 5; } return o; };
  const sat = daily(0.9), nasa = daily(0.9);
  const weather = { status: 'done', sat, nasa, satBase: calc.weatherBaseline(sat), nasaBase: calc.weatherBaseline(nasa) };
  const b = bill('2026-03-01', '2026-04-01', 0.70), r = run([b], setup, weather).results.get(b.id);
  near(r.weather.wi, 0.9, 1e-9); assert.equal(r.basis, 'weather'); near(r.pr, r.prTypical / 0.9, 1e-9); assert.equal(r.band, 'green');
  assert.equal(e.degradationFor({ setup, bills: [b], resultOf: () => ({ ...r, weatherRejected: true }) }), null);
});

test('engine edge: year-over-year leaves out months where the weather sources disagreed (ticket #45)', () => {
  const rec = (year, month, pr, extra = {}) => ({ midYear: year, midMonth: month, weather: { prAdjusted: pr, uncertain: false, source: 'both', days: 30, ...extra } });
  const rows = [rec(2025, 1, 0.8), rec(2025, 2, 0.8), ...Array.from({ length: 10 }, (_, k) => rec(2025, k + 3, 0.8)), rec(2026, 1, 0.79), rec(2026, 2, 0.6, { uncertain: true })];
  const bills = rows.map((_, k) => ({ id: k })), resultOf = (b) => rows[b.id];
  const d = e.degradationFor({ setup: { warrantyPct: 0.5 }, bills, resultOf });
  assert.equal(d.pairs, 1); assert.ok(Math.abs(d.annualLossPct - 1.25) < 1e-9); assert.equal(d.warrantyPct, 0.5);
});

// T7d (task 24, impeccable P2/P3, 3 Dec 2026): the weather result on the bill's own answer, and the early tag as a chip plus a sentence.
test('weatherLine: one plain sentence from the combined weather index', () => {
  assert.equal(e.weatherLine(null), '');
  assert.equal(e.weatherLine({ missing: true }), 'No weather data for these dates from either source.');
  assert.equal(e.weatherLine({ wi: 0.88, uncertain: false, inferred: false }), 'Weather: the sun in this period was 12% cloudier than a typical period.');
  assert.equal(e.weatherLine({ wi: 1.07, uncertain: false, inferred: false }), 'Weather: the sun in this period was 7% sunnier than a typical period.');
  assert.equal(e.weatherLine({ wi: 0.996, uncertain: false, inferred: false }), 'Weather: the sun in this period was about the same as a typical period.');
  assert.equal(e.weatherLine({ wi: 0.9, uncertain: true, inferred: false }), 'Weather: the sun in this period was 10% cloudier than a typical period. The two sources disagree, so this is uncertain.');
  assert.equal(e.weatherLine({ wi: 0.9, uncertain: false, inferred: true }), 'Weather: the sun in this period was 10% cloudier than a typical period. This comes from one source only.');
});
test('earlyNote: says why the pace will move, in a sentence, for each season', () => {
  assert.match(e.earlyNote('wet'), /^Your bills so far cover rainy months/);
  assert.match(e.earlyNote('dry'), /^Your bills so far cover sunny months/);
  assert.match(e.earlyNote('mixed'), /^You have under a year of bills/);
  assert.equal(e.earlyNote('other'), '');
  for (const k of ['wet', 'dry', 'mixed']) assert.ok(!e.earlyNote(k).includes('—') && e.earlyNote(k).endsWith('.'));
});

// Fred, 4 Dec 2026: the hybrid example's live check left out both same-month pairs and the card never showed. The two causes,
// rebuilt with synthetic weather: October 2026's sources 12 points apart (uncertain), and satellite data ending on 19 Nov
// (the archive lags about 2 weeks), so November 2026 is NASA POWER alone and cannot pair with a cross-checked November 2025.
test('engine golden: year over year says why each same-month pair was left out, then pairs once the satellite catches up', () => {
  const days = (to) => { const o = []; for (let t = Date.parse('2020-01-01'); t < Date.parse(to); t += 86400000) o.push(new Date(t).toISOString().slice(0, 10)); return o; };
  const make = (f, satEnd) => Object.fromEntries(days('2026-12-01').map((d) => [d, satEnd && d >= satEnd ? null : 5 * f(d)]));
  const sat = (satEnd) => make(() => 1, satEnd), nasa = make((d) => (d.startsWith('2026-10') ? 0.88 : 1));
  const wx = (s) => ({ status: 'done', sat: s, nasa, satBase: calc.weatherBaseline(s), nasaBase: calc.weatherBaseline(nasa) });
  const iso = (k) => new Date(Date.UTC(2025, 9 + k, 1)).toISOString().slice(0, 10);
  const bills = Array.from({ length: 14 }, (_, k) => bill(iso(k), iso(k + 1), 0.78));
  const early = run(bills, setup, wx(sat('2026-11-20'))), resultOf = (b) => early.results.get(b.id);
  assert.equal(resultOf(bills[13]).weather.source, 'nasa'); assert.equal(resultOf(bills[12]).weather.uncertain, true);
  assert.equal(e.degradationFor({ setup, bills, resultOf }), null);
  assert.deepEqual(e.degradationGaps({ bills, resultOf }), [
    'November 2025 and November 2026: the two months were checked against different weather sources, so they are not compared. Satellite data arrives about 2 weeks late, so a recent month may have one source only. Check the weather again later.',
    'October 2025 and October 2026: October 2026 has weather figures from the two sources more than 5 points apart, so it is uncertain.',
  ]);
  const later = run(bills, setup, wx(sat(null))), resultLater = (b) => later.results.get(b.id);
  const d = e.degradationFor({ setup: { warrantyPct: 0.55 }, bills, resultOf: resultLater });
  assert.equal(d.pairs, 1); near(d.annualLossPct, 0, 1e-9); assert.equal(d.exceedsWarranty, false);
  assert.deepEqual(e.degradationGaps({ bills, resultOf: resultLater }), []);
});

test('engine edge: year-over-year gaps stay empty with no weather check or under 13 months, and name missing or implausible data', () => {
  const rec = (year, month, weather) => ({ midYear: year, midMonth: month, weather });
  const ok = { prAdjusted: 0.8, uncertain: false, source: 'both', days: 30 };
  const gaps = (rows) => e.degradationGaps({ bills: rows.map((_, k) => ({ id: k })), resultOf: (b) => rows[b.id] });
  assert.deepEqual(gaps([rec(2025, 3, null), rec(2026, 3, null)]), []);
  assert.deepEqual(gaps([rec(2025, 3, ok), rec(2026, 2, ok)]), []);
  assert.deepEqual(gaps([rec(2025, 3, ok), rec(2026, 3, { missing: true })]), ['March 2025 and March 2026: March 2026 has no weather data from either source.']);
  assert.deepEqual(gaps([rec(2025, 3, { ...ok, prAdjusted: 0.95 }), rec(2026, 3, ok)]),
    ['March 2025 and March 2026: March 2025 gives a weather-adjusted PR outside what panels can make, so its weather data looks off.']);
  // Two bills in one month: one usable bill is enough, as calc.degradation averages them.
  assert.deepEqual(gaps([rec(2025, 3, ok), rec(2026, 3, ok), rec(2026, 3, { ...ok, uncertain: true })]), []);
  for (const line of gaps([rec(2025, 3, ok), rec(2026, 3, { ...ok, source: 'nasa' })])) assert.ok(!line.includes('—'));
});
