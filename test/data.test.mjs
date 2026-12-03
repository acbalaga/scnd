import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serialize, parse, keptText, restoreKept, STORAGE_KEY } from '../public/js/data.js';

const setup = { lat: 14.6, lon: 121, kWp: 5.5, acKw: 5, tilt: 10, azimuth: 0, commissioned: '2025-06', hybrid: false, netMetering: true, cost: 300000, promisedYears: 6, place: 'Manila', junk: 'x' };
const bills = [{ id: 7, start: '2026-01-15', end: '2026-02-14', inverterKwh: 560, importKwh: 300, exportKwh: 220, genRate: 9.7, varCharges: 3600, total: 2100, outageHours: '', extra: 'y' }];

test('serialize then parse round-trips setup and bills, dropping unknown fields and ids', () => {
  const r = parse(serialize(setup, bills, new Date('2026-09-29')));
  assert.equal(r.error, undefined);
  assert.equal(r.setup.kWp, 5.5); assert.equal(r.setup.commissioned, '2025-06'); assert.equal(r.setup.netMetering, true);
  assert.equal(r.setup.junk, undefined); assert.equal(r.bills[0].id, undefined); assert.equal(r.bills[0].extra, undefined);
  assert.equal(r.bills[0].exportKwh, 220); assert.equal(r.bills[0].outageHours, '');
});
test('serialize records the format, version and save date and nothing about an installer', () => {
  const j = JSON.parse(serialize(setup, bills, new Date('2026-09-29')));
  assert.deepEqual([j.format, j.version, j.saved], ['scnd', 1, '2026-09-29']);
  assert.ok(!/installer/i.test(JSON.stringify(j)));
});
test('parse rejects non-JSON, wrong format, wrong version and missing parts', () => {
  assert.match(parse('not json').error, /not valid JSON/);
  assert.match(parse('{"format":"other"}').error, /not a SCND/);
  assert.match(parse('{"format":"scnd","version":2,"setup":{},"bills":[]}').error, /version 2/);
  assert.match(parse('{"format":"scnd","version":1}').error, /missing/);
});
test('parse rejects text in number fields, bad dates and too many bills', () => {
  const base = JSON.parse(serialize(setup, bills));
  assert.match(parse(JSON.stringify({ ...base, setup: { ...base.setup, kWp: '5.5abc' } })).error, /kWp/);
  assert.match(parse(JSON.stringify({ ...base, bills: [{ ...base.bills[0], start: '15/01/2026' }] })).error, /start/);
  assert.match(parse(JSON.stringify({ ...base, bills: Array(61).fill(base.bills[0]) })).error, /at most/);
  assert.match(parse('x'.repeat(1_000_001)).error, /too large/);
});

test('parse accepts a version 1 file saved before the battery and warranty fields existed', () => {
  const old = JSON.parse(serialize(setup, bills));
  for (const k of ['warrantyPct', 'batteryCost']) delete old.setup[k];
  for (const k of ['chargeKwh', 'dischargeKwh', 'homeLoadKwh']) delete old.bills[0][k];
  const r = parse(JSON.stringify(old));
  assert.equal(r.error, undefined); assert.equal(r.setup.warrantyPct, ''); assert.equal(r.bills[0].chargeKwh, '');
});
test('serialize keeps battery and warranty fields', () => {
  const r = parse(serialize({ ...setup, warrantyPct: 0.5, batteryCost: 150000 }, [{ ...bills[0], chargeKwh: 120, dischargeKwh: 108, homeLoadKwh: 440 }]));
  assert.equal(r.setup.warrantyPct, 0.5); assert.equal(r.setup.batteryCost, 150000); assert.equal(r.bills[0].dischargeKwh, 108);
});

test('serialize then parse keeps the charge unit and both ways of entering charges', () => {
  const b = [{ ...bills[0], chargeUnit: 'rate', varRate: 12, genAmount: '' }];
  const r = parse(serialize(setup, b));
  assert.equal(r.bills[0].chargeUnit, 'rate'); assert.equal(r.bills[0].varRate, 12); assert.equal(r.bills[0].genRate, 9.7);
});
test('parse opens a file saved before the charge unit existed as amounts, generation amount worked out', () => {
  const old = JSON.parse(serialize(setup, bills));
  for (const k of ['chargeUnit', 'genAmount', 'varRate']) delete old.bills[0][k];
  const r = parse(JSON.stringify(old));
  assert.equal(r.error, undefined);
  assert.equal(r.bills[0].chargeUnit, 'amount'); assert.equal(r.bills[0].genAmount, 2910); assert.equal(r.bills[0].varCharges, 3600);
});

// Ticket #43: the copy kept on the device.
test('keep golden: the kept copy is the save-file text and restores to the same setup and bills', () => {
  const setup = { lat: 14.6, lon: 121, kWp: 5.5, acKw: 5, tilt: 10, azimuth: 0, hybrid: false, netMetering: true, place: 'Manila' };
  const bills = [{ start: '2026-09-01', end: '2026-10-01', inverterKwh: 600, importKwh: 300, exportKwh: 200, chargeUnit: 'amount', genAmount: 2910, varCharges: 3600 }];
  const text = keptText({ setup, bills, example: false, savedOn: new Date('2026-11-14T00:00:00Z') });
  assert.equal(STORAGE_KEY, 'scnd-data');
  const r = restoreKept(text);
  assert.equal(r.setup.place, 'Manila'); assert.equal(r.setup.kWp, 5.5); assert.equal(r.bills[0].inverterKwh, 600); assert.equal(r.bills[0].start, '2026-09-01');
});
test('keep edge: an example is never kept, and a damaged or hostile copy restores nothing', () => {
  assert.equal(keptText({ setup: {}, bills: [], example: 'ongrid' }), null);
  assert.equal(restoreKept(null), null); assert.equal(restoreKept(''), null); assert.equal(restoreKept('{not json'), null);
  assert.equal(restoreKept(JSON.stringify({ format: 'scnd', version: 1, setup: { kWp: 'DROP TABLE' }, bills: [] })), null);
});

// Ticket #47: values no real system has are refused in a save file, and blanked in the copy kept on the device.
test('parse edge: out-of-range setup and bill values are refused with a plain message', () => {
  const file = (setup = {}, bill = {}) => JSON.stringify({ format: 'scnd', version: 1, setup: { lat: 14.6, lon: 121, kWp: 5, acKw: 5, tilt: 10, azimuth: 0, ...setup }, bills: [{ start: '2026-09-01', end: '2026-10-01', inverterKwh: 500, ...bill }] });
  assert.equal(parse(file()).error, undefined);
  assert.match(parse(file({ tilt: 95 })).error, /tilt.*0 to 90/);
  assert.match(parse(file({ azimuth: 270 })).error, /facing/);
  assert.match(parse(file({ lat: 40 })).error, /latitude/);
  assert.match(parse(file({ lon: 100 })).error, /longitude/);
  assert.match(parse(file({ kWp: 0 })).error, /above zero/);
  assert.match(parse(file({ cost: -1 })).error, /zero or more/);
  assert.match(parse(file({}, { exportKwh: -3 })).error, /Bill 1: "exportKwh" cannot be below zero/);
  assert.equal(parse(file({ cost: '', kWp: '' })).error, undefined);   // blanks are fine
});
test('keep edge: an out-of-range value in the kept copy is blanked, the rest is kept', () => {
  const text = JSON.stringify({ format: 'scnd', version: 1, setup: { lat: 14.6, lon: 121, kWp: 5, acKw: 5, tilt: 95, azimuth: 0 }, bills: [{ start: '2026-09-01', end: '2026-10-01', inverterKwh: 500, exportKwh: -3 }] });
  const r = restoreKept(text);
  assert.equal(r.setup.tilt, ''); assert.equal(r.setup.kWp, 5); assert.equal(r.bills[0].exportKwh, ''); assert.equal(r.bills[0].inverterKwh, 500);
});

// A1 (3 Dec 2026): the carry-in field is optional. A save file from before it loads with it blank, and one with it round-trips.
test('credit carried from the last bill round-trips, and an older file loads it blank', () => {
  const withIn = parse(serialize(setup, [{ ...bills[0], creditIn: 3650 }], new Date('2026-12-03')));
  assert.equal(withIn.bills[0].creditIn, 3650);
  const old = JSON.parse(serialize(setup, bills)); delete old.bills[0].creditIn;
  assert.equal(parse(JSON.stringify(old)).bills[0].creditIn, '');
  assert.match(parse(JSON.stringify({ ...old, bills: [{ ...old.bills[0], creditIn: -5 }] })).error, /creditIn/);
});
test('export credit on the bill (A2) round-trips, a minus sign is kept as the amount, and an older file loads it blank', () => {
  assert.equal(parse(serialize(setup, [{ ...bills[0], creditBill: 4850 }])).bills[0].creditBill, 4850);
  assert.equal(parse(serialize(setup, [{ ...bills[0], creditBill: -4850 }])).bills[0].creditBill, 4850);
  const old = JSON.parse(serialize(setup, bills)); delete old.bills[0].creditBill;
  assert.equal(parse(JSON.stringify(old)).bills[0].creditBill, '');
});
test('export in the inverter app (C4) round-trips and an older file loads it blank', () => {
  assert.equal(parse(serialize(setup, [{ ...bills[0], appExportKwh: 230 }])).bills[0].appExportKwh, 230);
  const old = JSON.parse(serialize(setup, bills)); delete old.bills[0].appExportKwh;
  assert.equal(parse(JSON.stringify(old)).bills[0].appExportKwh, '');
});
