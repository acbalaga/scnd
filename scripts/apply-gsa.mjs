// Build public/data/gsa-fix.json: the Global Solar Atlas correction to the NASA POWER sun grid at every 0.1 degree point
// GSA covers (task 24 T3, Fred, 4 Dec 2026: "scale grid + measured flag"). No network, no dependencies.
// Usage: node scripts/apply-gsa.mjs   (re-run after build-grid.mjs or a new GSA download; same inputs, same output)
//
// Input: scripts/data/gsa-lattice.json, GSA at each 0.1 degree point (the app rounds every location to 0.1 degree), from
// Fred's manual country download through scripts/gsa-points.py --lattice. The GSA terms forbid automated access.
// A 0.5 degree grid fitted to GSA by least squares still missed it by 2% (median) to 7% (90th percentile), too coarse
// for coast and terrain, so the correction is stored per point instead (grid.js applyGsa, sunCaution).
import { readFileSync, writeFileSync } from 'node:fs';
import { lookup } from '../public/js/grid.js';
import { GSA_MANILA_GHI_KWH_M2_MONTH } from '../test/fixtures-gsa.mjs';
import { buildFix, manilaFactor } from './gsa-calib.mjs';

const read = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const nasa = read('../public/data/ph-grid.json');
const rows = read('./data/gsa-lattice.json').points;
const mnl = read('./data/gsa-points.json').points.Manila;

const m = lookup(nasa, mnl.lat, mnl.lon);
const factor = manilaFactor({
  ghi: m.ghi, dif: m.dif, lat: mnl.lat, tilt: mnl.OPTA.pixel,
  pvout: Array.from({ length: 12 }, (_, q) => mnl[`PVOUT_${String(q + 1).padStart(2, '0')}`].box),
  gsaMonthly: GSA_MANILA_GHI_KWH_M2_MONTH,
});

const fix = {
  meta: {
    source: 'Data obtained from the Global Solar Atlas 2.0, a free, web-based application developed and operated by the company '
      + 'Solargis s.r.o. on behalf of the World Bank Group, utilizing Solargis data, with funding provided by the Energy Sector Management '
      + 'Assistance Program (ESMAP). For additional information: https://globalsolaratlas.info. CC BY 4.0. Country GIS download, 4 Dec 2026.',
    k: 'GSA annual GHI over the NASA POWER grid (ph-grid.json) at the point, minus 1, in thousandths; null where GSA has no point.',
    run: 'index: [from month, to month (0 = Jan), 1 grid sunnier than GSA or -1 less sunny, mean gap %], where 3 or more months in a row differ by over 5% (grid.js sunRun).',
    built: '2026-12-04',
  },
  ...buildFix(rows, nasa, factor),
};
const text = JSON.stringify(fix);
writeFileSync(new URL('../public/data/gsa-fix.json', import.meta.url), text);
const ks = fix.k.filter((v) => v !== null);
console.log(`Wrote public/data/gsa-fix.json: ${(text.length / 1024).toFixed(1)} KB, ${ks.length} points, factor ${(1 + Math.min(...ks) / 1000).toFixed(3)} to ${(1 + Math.max(...ks) / 1000).toFixed(3)}, ${Object.keys(fix.run).length} with a sun run.`);
