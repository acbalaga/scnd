// Compares the uncorrected typical-year sun grid (public/data/ph-grid.json, NASA POWER, before the GSA fix the app applies)
// with Global Solar Atlas at the 17 city points: the before picture in docs/gsa-check-2026-12-04.md. Task 24 T3 (Fred, 4 Dec 2026). Reads scripts/data/gsa-points.json (made by scripts/gsa-points.py from
// Fred's manual GSA download). No network. Run: node scripts/gsa-check.mjs
//
// GSA's country download has annual GHI but monthly PV output (PVOUT) only, so:
// - Annual: grid annual GHI against GSA annual GHI, direct.
// - Monthly: GSA monthly GHI is estimated as GSA annual GHI x shape, where shape is GSA PVOUT turned back into GHI
//   with this app's own POA model (calc.poaMonth, GSA optimum tilt, facing south, NASA diffuse fraction), times a
//   per-month factor fitted at Manila, the one point with real GSA monthly GHI (test/fixtures-gsa.mjs). The factor
//   carries what the POA model leaves out (module temperature, angle losses). It is assumed the same everywhere.
import { readFileSync } from 'node:fs';
import { poaMonth } from '../public/js/calc.js';
import { lookup } from '../public/js/grid.js';
import { GSA_MANILA_GHI_KWH_M2_MONTH as GSA_MNL } from '../test/fixtures-gsa.mjs';

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const grid = JSON.parse(readFileSync(new URL('../public/data/ph-grid.json', import.meta.url)));
const gsa = JSON.parse(readFileSync(new URL('./data/gsa-points.json', import.meta.url)));
const field = process.argv[2] === 'pixel' ? 'pixel' : 'box';
const sum = (a) => a.reduce((s, x) => s + x, 0);
const norm = (a) => { const t = sum(a); return a.map((x) => x / t); };

// Per point: grid monthly GHI (kWh/m2/month) and GHI per unit PVOUT, before the Manila factor.
function point(name) {
  const p = gsa.points[name], c = lookup(grid, p.lat, p.lon);
  const ghiM = c.ghi.map((g, m) => g * DAYS[m]);
  const tilt = p.OPTA.pixel ?? p.OPTA.box;
  const poa = c.ghi.map((g, m) => poaMonth({ ghi: g, dif: c.dif[m], tilt, azimuth: 0, lat: p.lat, month: m + 1 }));
  const pv = Array.from({ length: 12 }, (_, m) => p[`PVOUT_${String(m + 1).padStart(2, '0')}`][field]);
  const toGhi = pv.map((v, m) => v * ghiM[m] / poa[m]); // PVOUT scaled by the model's GHI/POA ratio
  return { p, ghiM, toGhi, gsaYear: p.GHI[field], tilt };
}

const mnl = point('Manila');
const factor = norm(GSA_MNL).map((s, m) => s / norm(mnl.toGhi)[m]);

const rows = Object.keys(gsa.points).map((name) => {
  const x = point(name);
  const est = norm(x.toGhi.map((v, m) => v * factor[m])).map((s) => s * x.gsaYear);
  const err = x.ghiM.map((g, m) => g / est[m] - 1);
  return { name, tilt: x.tilt, year: sum(x.ghiM) / x.gsaYear - 1, err, worst: Math.max(...err.map(Math.abs)) };
});

const pct = (v) => (v >= 0 ? '+' : '') + (100 * v).toFixed(1);
console.log(`GSA field: ${field}. Grid against GSA, % (monthly from PVOUT shape, Manila factor).`);
console.log('Manila factor (1 = POA model matches GSA):', factor.map((f) => f.toFixed(3)).join(' '));
console.log('city            tilt  year |   Jan   Feb   Mar   Apr   May   Jun   Jul   Aug   Sep   Oct   Nov   Dec | worst  >5%');
for (const r of rows) {
  const over = r.err.filter((e) => Math.abs(e) > 0.05).length;
  console.log(`${r.name.padEnd(15)} ${String(r.tilt).padStart(4)} ${pct(r.year).padStart(5)} | ${r.err.map((e) => pct(e).padStart(5)).join(' ')} | ${pct(r.worst).padStart(5)} ${String(over).padStart(3)}`);
}
