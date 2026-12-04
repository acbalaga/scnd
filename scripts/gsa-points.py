"""Read Global Solar Atlas v2 rasters (AAIGRID, country download) at the SCND city points.

One-off validation helper (task 24 T3, Fred 4 Dec 2026). GSA is the validation reference only: Fred downloads the
country zip by hand (the GSA terms forbid automated access), this reads the unzipped folder locally, and only the
extracted point values are committed. Data: Global Solar Atlas 2.0, Solargis s.r.o. for the World Bank Group,
funded by ESMAP, CC BY 4.0, https://globalsolaratlas.info

Usage: python3 scripts/gsa-points.py <unzipped AAIGRID folder> > scripts/data/gsa-points.json
Points come from public/js/cities.js. For each layer: the pixel at the point and the mean over the +-0.05 deg box a
0.1 deg rounded coordinate stands for (sea and other NODATA pixels skipped).
"""
import json, os, re, sys

HALF = 0.05

def cities():
    src = open(os.path.join(os.path.dirname(__file__), '..', 'public', 'js', 'cities.js')).read()
    return [(n, float(a), float(b)) for n, a, b in re.findall(r"\['([^']+)', ([\d.]+), ([\d.]+)\]", src)]

def read(path, pts):
    with open(path) as f:
        h = {}
        for _ in range(6):
            k, v = f.readline().split()
            h[k.lower()] = float(v)
        ncols, nrows, x0, y0, cs, nd = int(h['ncols']), int(h['nrows']), h['xllcorner'], h['yllcorner'], h['cellsize'], h['nodata_value']
        row = lambda lat: nrows - 1 - int((lat - y0) / cs)
        col = lambda lon: int((lon - x0) / cs)
        want = {}
        for k, (_, lat, lon) in enumerate(pts):
            r0, r1 = row(lat + HALF), row(lat - HALF)
            for r in range(r0, r1 + 1):
                want.setdefault(r, []).append(k)
        acc = [[0.0, 0, None] for _ in pts]
        for r in range(nrows):
            line = f.readline()
            if r not in want:
                continue
            vals = line.split()
            for k in want[r]:
                _, lat, lon = pts[k]
                for c in range(col(lon - HALF), col(lon + HALF) + 1):
                    v = float(vals[c])
                    if abs(v - nd) < 1e-30 or v < -1e30:
                        continue
                    acc[k][0] += v; acc[k][1] += 1
                if r == row(lat):
                    v = float(vals[col(lon)])
                    acc[k][2] = None if abs(v - nd) < 1e-30 else v
            if r >= max(want):
                break
    return [{'pixel': a[2], 'box': a[0] / a[1] if a[1] else None, 'n': a[1]} for a in acc]

def main(folder):
    pts = cities()
    out = {'source': 'Global Solar Atlas 2.0 (Solargis s.r.o. for the World Bank Group, ESMAP), CC BY 4.0, https://globalsolaratlas.info. '
                     'Country GIS download LTAym_YearlyMonthlyTotals, AAIGRID, downloaded by Fred 4 Dec 2026.',
           'units': {'GHI': 'kWh/m2/year', 'DIF': 'kWh/m2/year', 'OPTA': 'degrees', 'PVOUT_mm': 'kWh/kWp per month'},
           'points': {n: {'lat': a, 'lon': b} for n, a, b in pts}}
    layers = [('GHI', 'GHI.asc'), ('DIF', 'DIF.asc'), ('OPTA', 'OPTA.asc')] + [(f'PVOUT_{m:02d}', f'monthly/PVOUT_{m:02d}.asc') for m in range(1, 13)]
    for name, rel in layers:
        for (n, _, _), v in zip(pts, read(os.path.join(folder, rel), pts)):
            out['points'][n][name] = {'pixel': None if v['pixel'] is None else round(v['pixel'], 2), 'box': None if v['box'] is None else round(v['box'], 2), 'n': v['n']}
        print(name, file=sys.stderr)
    json.dump(out, sys.stdout, indent=1)

if __name__ == '__main__':
    main(sys.argv[1])
