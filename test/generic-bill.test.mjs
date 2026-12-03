// A3 (Fred, 3 Dec 2026): there are no real bills, so the generic bill in the "How to read your net-metered electric bill"
// guide is a made-up fixture whose lines add up to its printed total. This keeps the tutorial and the maths in step:
// billDecode, fed the fields an owner would copy from it, must reconcile within ROUND_PHP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
