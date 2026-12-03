// A3 (Fred, 3 Dec 2026): there are no real bills, so the generic bill in the "How to read your net-metered electric bill"
// guide is a made-up fixture whose lines add up to its printed total. This keeps the tutorial and the maths in step:
// billDecode, fed the fields an owner would copy from it, must reconcile within ROUND_PHP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as calc from '../public/js/calc.js';

const bill = JSON.parse(readFileSync(new URL('./fixtures-generic-bill.json', import.meta.url), 'utf8'));
const sum = (xs) => xs.reduce((a, v) => a + v, 0);
const near = (a, b, tol = calc.ROUND_PHP) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const nm = bill.netMetering, kwhIn = bill.metering.import.kwh;
// What the owner copies off the bill into SCND (see the guide's section 3 to 7 mapping).
const fields = { importKwh: kwhIn, exportKwh: bill.metering.export.kwh, genRate: nm.exportCreditRate, varCharges: bill.variableTotal, total: bill.currentCharges, creditIn: nm.creditBroughtForward, creditPrinted: Math.abs(nm.exportCredit) };

test('generic bill fixture: the meter readings give the kWh, and every line adds up to the printed totals', () => {
  for (const r of Object.values(bill.metering)) assert.equal((r.present - r.previous) * r.multiplier, r.kwh);
  for (const l of bill.variable.filter((x) => x.perKwh !== undefined)) near(l.perKwh * kwhIn, l.amount, 0.005);
  const vatable = bill.variable.filter((l) => l.perKwh !== undefined && l.vat !== false);
  near(bill.variable.find((l) => l.rate).rate * sum(vatable.map((l) => l.amount)), bill.variable.find((l) => l.rate).amount, 0.005);
  near(sum(bill.variable.map((l) => l.amount)), bill.variableTotal, 0.005);
  near(sum(bill.fixed.map((l) => l.amount)), bill.fixedTotal, 0.005);
  near(bill.variableTotal + nm.exportCredit - nm.creditBroughtForward + bill.fixedTotal - nm.creditCarriedToNext, bill.currentCharges, 0.005);
  near(bill.currentCharges + bill.unpaidEarlierBills, bill.totalAmountDue, 0.005);
  near(nm.exportKwh * nm.exportCreditRate, -nm.exportCredit, 0.005);
});

test('generic bill reconciles through billDecode: what is left after the credit plus the fixed charges is the current charges', () => {
  const d = calc.billDecode(fields);
  assert.ok(!calc.isError(d));
  near(d.rImport, bill.variableTotal / kwhIn);
  near(d.exportCredit, 1496); near(d.afterCredit, bill.variableTotal - 1496 - 120);
  near(d.other, bill.fixedTotal);   // everything outside the variable charges is the fixed charges
  assert.deepEqual(d.flags, []); assert.equal(d.noFixed, false); assert.equal(d.excess, 0);
});
test('generic bill: using the total due with earlier unpaid bills instead of the current charges is caught as a mismatch of the fixed charges', () => {
  const d = calc.billDecode({ ...fields, total: bill.totalAmountDue });
  near(d.other, bill.fixedTotal + bill.unpaidEarlierBills);   // the slip the guide warns about (section 8)
});

// A4 (Fred, 3 Dec 2026): discounts are left out of the variable charges, so they land in "other" and lower it.
test('A4: a discount smaller than the fixed charges lowers "other" and raises no flag', () => {
  const d = calc.billDecode({ ...fields, total: bill.currentCharges - 100 });
  near(d.other, bill.fixedTotal - 100); assert.deepEqual(d.flags, []);
});
test('A4: a discount larger than the fixed charges makes "other" negative and the total-below-charges flag fires, with a discount-aware line', () => {
  const d = calc.billDecode({ ...fields, total: bill.currentCharges - 200 });
  assert.ok(d.other < -calc.ROUND_PHP); assert.ok(d.flags.includes('total_below_charges'));
  const html = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  assert.match(html, /total_below_charges:.*discount/);
});

// D (Fred, 3 Dec 2026): the guide's illustration is drawn from the fixture, so every figure on it must be in the fixture, and the
// anchors the bill form links to (B1) must exist on the page.
const guide = readFileSync(new URL('../public/guide/read-your-bill.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const money = (v) => v.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
test('guide (D2): the illustration carries the fixture\'s figures', () => {
  const svg = guide.match(/<svg[\s\S]*?<\/svg>/)[0], text = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(' | ');
  const figures = [...bill.variable.map((l) => l.amount), ...bill.fixed.map((l) => l.amount), bill.currentCharges, bill.unpaidEarlierBills, bill.totalAmountDue, -nm.exportCredit, nm.creditBroughtForward];
  for (const f of figures) assert.ok(text.includes(money(f)), `figure ${money(f)} is on the illustration`);
  for (const r of Object.values(bill.metering)) for (const n of [r.previous, r.present, r.kwh]) assert.ok(text.includes(n.toLocaleString('en-US')), `reading ${n}`);
  assert.ok(text.includes(nm.exportCreditRate.toFixed(4)));
  assert.match(guide, /Illustration with made-up numbers\. Not any utility's bill\. Your bill's labels and order may differ\./);
  assert.equal([...svg.matchAll(/class="con">(\d)</g)].map((m) => m[1]).join(''), '12345678', 'callouts 1 to 8 in order');
});
test('guide (D3, B1): the eight sections have anchors, and every link from the bill form lands on one', () => {
  for (const id of ['period', 'metering', 'variable', 'fixed', 'discounts', 'export', 'total', 'slips']) assert.match(guide, new RegExp(`<h2 id="${id}">`), id);
  const links = [...app.matchAll(/href="\/guide\/read-your-bill#([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(links.length >= 6);
  for (const l of links) assert.ok(guide.includes(`id="${l}"`), `#${l}`);
});
test('guide (D4): sources are dated and the six named sources are linked', () => {
  const src = guide.slice(guide.indexOf('<section class="sources">'));
  for (const host of ['celcor.com.ph', 'meralco.com.ph/residential/energy-solutions', 'meralco.com.ph/residential/understand-your-bill', 'davaolight.com', 'philstar.com', 'gmanetwork.com']) assert.ok(src.includes(host), host);
  assert.equal((src.match(/<li>/g) ?? []).length, 6);
  assert.ok([...src.matchAll(/<li>[\s\S]*?<\/li>/g)].every((m) => /\((read )?\d{1,2} \w{3} 2026\)/.test(m[0])));
  assert.match(guide, /See how one utility shows it/);
});
test('guide (D5): there are no per-utility bill pages', () => {
  assert.deepEqual(readdirSync(new URL('../public/guide/', import.meta.url)).filter((f) => /^bill-/.test(f)), []);
});
