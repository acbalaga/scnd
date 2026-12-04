"""Read Global Solar Atlas v2 rasters (AAIGRID, country download) at the SCND city points.

One-off validation helper (task 24 T3, Fred 4 Dec 2026). GSA is the validation reference only: Fred downloads the
country zip by hand (the GSA terms forbid automated access), this reads the unzipped folder locally, and only the
extracted point values are committed. Data: Global Solar Atlas 2.0, Solargis s.r.o. for the World Bank Group,
funded by ESMAP, CC BY 4.0, https://globalsolaratlas.info

Usage:
  python3 scripts/gsa-points.py <unzipped AAIGRID folder> > scripts/data/gsa-points.json
  python3 scripts/gsa-points.py <unzipped AAIGRID folder> --nodes > scripts/data/gsa-nodes.json
Cities (default): the points in public/js/cities.js, each layer as the pixel at the point and the mean over the
+-0.05 deg box a 0.1 deg rounded coordinate stands for. --nodes: every node of the 0.5 deg sun grid
(scripts/data/nasa-grid.json), mean over the +-0.05 deg box around the node, for scripts/apply-gsa.mjs.
NODATA and nan pixels, and pixels outside the raster are skipped; a box with none left is null.
"""
import json, math, os, re, sys


SOURCE = ('Global Solar Atlas 2.0 (Solargis s.r.o. for the World Bank Group, ESMAP), CC BY 4.0, https://globalsolaratlas.info. '
          'Country GIS download LTAym_YearlyMonthlyTotals, AAIGRID, downloaded by Fred 4 Dec 2026.')

def cities():
    src = open(os.path.join(os.path.dirname(__file__), '..', 'public', 'js', 'cities.js')).read()
    return [(n, float(a), float(b)) for n, a, b in re.findall(r"\['([^']+)', ([\d.]+), ([\d.]+)\]", src)]

def read(path, pts, half):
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
            r0, r1 = max(0, row(lat + half)), min(nrows - 1, row(lat - half))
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
                for c in range(max(0, col(lon - half)), min(ncols - 1, col(lon + half)) + 1):
                    v = float(vals[c])
                    if math.isnan(v) or abs(v - nd) < 1e-30 or v < -1e30:
                        continue
                    acc[k][0] += v; acc[k][1] += 1
                if r == row(lat) and 0 <= col(lon) < ncols:
                    v = float(vals[col(lon)])
                    acc[k][2] = None if math.isnan(v) or abs(v - nd) < 1e-30 else v
            if not want or r >= max(want):
                break
    return [{'pixel': a[2], 'box': a[0] / a[1] if a[1] else None, 'n': a[1]} for a in acc]

NODE_HALF = 0.05  # node value = GSA near the node point, since the app blends the four corner nodes bilinearly

def nodes():
    g = json.load(open(os.path.join(os.path.dirname(__file__), 'data', 'nasa-grid.json')))
    return [(f'{i},{j}', round(g['lat0'] + i * g['step'], 3), round(g['lon0'] + j * g['step'], 3))
            for i in range(g['nLat']) for j in range(g['nLon'])], NODE_HALF

def compact(folder, pts, half):
    """Node mode: one row per node, [GHI, OPTA, PVOUT 1..12] box means, or null with no GSA pixels."""
    cols = [read(os.path.join(folder, 'GHI.asc'), pts, half), read(os.path.join(folder, 'OPTA.asc'), pts, half)]
    cols += [read(os.path.join(folder, f'monthly/PVOUT_{m:02d}.asc'), pts, half) for m in range(1, 13)]
    rows = []
    for k in range(len(pts)):
        v = [c[k]['box'] for c in cols]
        rows.append(None if any(x is None for x in v) else [round(x, 2) for x in v])
    return rows

LATTICE = 0.1  # the app rounds every location to 0.1 deg, so these are the points it can ever evaluate

def block_means(path, step):
    """Mean of each step x step block centred on multiples of step (NODATA and nan skipped), as {(i, j): mean}."""
    acc = {}
    with open(path) as f:
        h = {}
        for _ in range(6):
            k, v = f.readline().split()
            h[k.lower()] = float(v)
        ncols, nrows, x0, y0, cs, nd = int(h['ncols']), int(h['nrows']), h['xllcorner'], h['yllcorner'], h['cellsize'], h['nodata_value']
        cj = [round((x0 + (c + 0.5) * cs) / step) for c in range(ncols)]
        for r in range(nrows):
            i = round((y0 + (nrows - r - 0.5) * cs) / step)
            for c, t in enumerate(f.readline().split()):
                v = float(t)
                if math.isnan(v) or abs(v - nd) < 1e-30 or v < -1e30:
                    continue
                a = acc.setdefault((i, cj[c]), [0.0, 0])
                a[0] += v; a[1] += 1
    full = (step / cs) ** 2  # pixels in a whole block
    return {k: a[0] / a[1] for k, a in acc.items()}, {k: a[1] / full for k, a in acc.items()}

def lattice(folder):
    """Every 0.1 deg point where GSA has GHI over at least half of the point's block: [lat, lon, GHI, OPTA, PVOUT Jan..Dec]."""
    ghi, cover = block_means(os.path.join(folder, 'GHI.asc'), LATTICE)
    layers = [block_means(os.path.join(folder, 'OPTA.asc'), LATTICE)[0]]
    layers += [block_means(os.path.join(folder, f'monthly/PVOUT_{m:02d}.asc'), LATTICE)[0] for m in range(1, 13)]
    rows = []
    for (i, j), g in sorted(ghi.items()):
        vals = [L.get((i, j)) for L in layers]
        if cover[(i, j)] < 0.5 or any(v is None for v in vals):
            continue
        rows.append([round(i * LATTICE, 1), round(j * LATTICE, 1), round(g), round(vals[0], 1)] + [round(v) for v in vals[1:]])
    return rows

def main(folder, mode):
    if mode == '--lattice':
        rows = lattice(folder)
        out = {'source': SOURCE, 'layout': 'One row per 0.1 deg point with GSA data: [lat, lon, GHI kWh/m2/year, OPTA degrees, PVOUT Jan..Dec kWh/kWp], '
                                           'each the mean over the +-0.05 deg block around the point. For scripts/apply-gsa.mjs.',
               'points': rows}
        json.dump(out, sys.stdout, separators=(',', ':'))
        return
    if mode == '--nodes':
        pts, half = nodes()
        out = {'source': SOURCE, 'layout': 'Row k is sun-grid node k (i * nLon + j, scripts/data/nasa-grid.json): [GHI kWh/m2/year, OPTA degrees, '
                         'PVOUT Jan..Dec kWh/kWp], means over the +-%s deg box around the node; null where GSA has no pixels.' % half,
               'nodes': compact(folder, pts, half)}
        json.dump(out, sys.stdout, separators=(',', ':'))
        return
    pts, half = cities(), 0.05
    out = {'source': SOURCE,
           'units': {'GHI': 'kWh/m2/year', 'DIF': 'kWh/m2/year', 'OPTA': 'degrees', 'PVOUT_mm': 'kWh/kWp per month'},
           'points': {n: {'lat': a, 'lon': b} for n, a, b in pts}}
    layers = [('GHI', 'GHI.asc'), ('DIF', 'DIF.asc'), ('OPTA', 'OPTA.asc')] + [(f'PVOUT_{m:02d}', f'monthly/PVOUT_{m:02d}.asc') for m in range(1, 13)]
    for name, rel in layers:
        for (n, _, _), v in zip(pts, read(os.path.join(folder, rel), pts, half)):
            out['points'][n][name] = {'pixel': None if v['pixel'] is None else round(v['pixel'], 2), 'box': None if v['box'] is None else round(v['box'], 2), 'n': v['n']}
        print(name, file=sys.stderr)
    json.dump(out, sys.stdout, indent=1)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else '')
