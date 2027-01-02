"""Calculates tests/reference/generalized.json from the text of ADCIRC's own source.

The preprocessor (wind/aswip.F), the vortex module (wind/vortex.F) and the model's own use of them
(NWS20GET in src/wind.F) are turned into Python by scripts/fortran.py, and run on storm files.

    python3 scripts/make_generalized_reference.py /path/to/adcirc   (commit 452678a)
"""
import csv
import datetime
import json
import math
import re
import sys

from fortran import Array, Unit, descriptors, read_line, write_line

root = sys.argv[1]
text = {name: open(f'{root}/{path}').read() for name, path in
        {'vortex': 'wind/vortex.F', 'aswip': 'wind/aswip.F', 'wind': 'src/wind.F', 'global': 'src/global.F', 'constants': 'src/constants.F90'}.items()}


def constant(name):
    m = re.search(rf'^\s*real\(8\).*::\s*{name}\s*=\s*([-\d.dDeE]+)', text['constants'], re.I | re.M)
    return float(m.group(1).lower().replace('d', 'e'))


c = {k.lower(): constant(k) for k in ('Rearth', 'omega', 'RhoAir', 'windReduction', 'one2ten', 'PRBCKGRND', 'mb2pa', 'nm2m')}
c.update(deg2rad=math.pi / 180, rad2deg=180 / math.pi, m2nm=1 / c['nm2m'], kt2ms=c['nm2m'] / 3600, ms2kt=3600 / c['nm2m'],
         rhowat0=1.0, g=1.0)

common = Unit(c)
common.routine(text['global'], 'sphericalDistance')

vortex = Unit({**c, 'sphericaldistance': common.env['sphericaldistance']})
vortex.module(text['vortex'][:re.search(r'^ +CONTAINS', text['vortex'], re.M).start()])
ROUTINES = ['getUseQuadrantVr', 'findRoot', 'newVortex', 'VhWithCori', 'VhNoCori', 'calcRmaxes', 'newVortexFull', 'setVortex', 'VhWithCoriFull', 'calcRmaxesFull', 'rotate', 'fang',
            'uvpr', 'interpR', 'spInterp', 'uvtrans', 'fitRmaxes4', 'setUseQuadrantVr', 'setIsotachWindSpeeds', 'setIsotachRadii',
            'getShapeParameter', 'getRmaxes', 'setUseVmaxesBL', 'getVmaxesBL', 'setVmaxesBL', 'getShapeParameters', 'getPhiFactors']
code = [vortex.routine(text['vortex'], name) for name in ROUTINES]


def form(part, label):
    """The format statement with a label."""
    joined = re.sub(r'\n {5}[^\s0]', '', part)
    return descriptors(re.search(rf'^\s*{label}\s+FORMAT\((.*)\)[^)]*$', joined, re.I | re.M).group(1))


def piece(name, start, end):
    t = text[name]
    a = re.search(start, t, re.I | re.M).start()
    return t[a:a + re.search(end, t[a:], re.I | re.M).end()]


shared = {**c, 'sphericaldistance': common.env['sphericaldistance'], **{r.lower(): vortex.env[r.lower()] for r in ROUTINES}}


def prepare(rows):
    """What the preprocessor writes for the rows of a track file with hours in the forecast column."""
    unit = Unit({**shared, 'num_entry': len(rows), 'nws': 20, 'approach': 2, 'method': 4, 'geostrophic_switch': True,
                 'constantrmax': False, 'percentspecified': False, 'vmax_percent': 0.0})
    unit.outs.update(vortex.outs)
    source = piece('aswip', r'^ +subroutine processAsymmetricTrackFile', r'^ +end subroutine processAsymmetricTrackFile')
    head = text['aswip'][:re.search(r'^ +contains', text['aswip'], re.M | re.I).start()]
    unit.module(head)
    unit.env.update(num_entry=len(rows), nws=20, approach=2, method=4, geostrophic_switch=True, constantrmax=False,
                    percentspecified=False, vmax_percent=0.0)
    for i in range(4):  # As the program sets them before it starts.
        unit.env['quadrantangles'][i + 1] = c['deg2rad'] * (45 - 90 * i)
    lines = iter(rows)
    form22 = form(source, 22)
    unit.env['read_'] = lambda label: read_line(form22, next(lines))
    # Counting the rows, and opening the file, is done here instead.
    source = re.sub(r'^      num_entry=0\n.*?^991 +continue\n', '', source, flags=re.S | re.M)
    code.append(unit.routine(source, 'processasymmetrictrackfile'))
    unit.env['processasymmetrictrackfile']('')
    e = unit.env
    writer = piece('aswip', r'^ +subroutine writeAsymmetricInputFile', r'^ +end subroutine writeAsymmetricInputFile')
    given = re.search(r'WRITE\(222,27\)(.*?)\n\n', writer, re.S).group(1)
    names = [re.sub(r'\s+', '', x).lower() for x in re.split(r',(?![^(]*\))', re.sub(r'\n {5}&', '', given))]
    wanted = ['advr(ient)', 'iyear(ient)', 'imth(ient)', 'iday(ient)', 'ihr(ient)', 'casttype(ient)', 'ifcstinc(ient)', 'ilat(ient)', 'ns',
              'ilon(ient)', 'ew', 'ispd(ient)', 'icpress(ient)', 'ivr(ient)']
    assert names[:14] == wanted, names
    form27 = form(writer, 27)
    out = []
    for n in range(1, len(rows) + 1):
        four = lambda a: [e[a][n, i] for i in (1, 2, 3, 4)]
        nint = e['nint']
        out.append(write_line(form27, [*(e[x.split('(')[0]][n] if '(' in x else e[x] for x in wanted), *four('ir'), e['ipn'][n],
                                       e['atcfrmw'][n], nint(e['h_dir'][n]), nint(e['h_speed'][n]), e['stormname'][n], e['cycle_num'][n],
                                       e['isotachs_per_cycle'][e['cycle_num'][n]], *four('quadflag'), *four('rmaxw'), e['hollb'][n],
                                       *four('hollbs'), *four('vmaxesbl')]))
    return out


def model(rows, times, places):
    """Wind and pressure that the model gets from those rows. Times are in hours and in order."""
    np = len(places)
    unit = Unit({**shared, 'rnday': 0.0, 'np': np, 'geofactor': 1, 'writefullcirclermaxes': False, 'writeradialvandp': False,
                 'writespatialvandp': False, 'writespatialuvp': False, 'foundeye': False})
    unit.outs.update(vortex.outs)
    unit.kinds.update(slam='r', sfea='r', eyelat='r', eyelon='r')
    for name in ('quadflag4', 'quadir4', 'rmaxes4', 'bs4', 'vmbl4'):
        unit.kinds[name] = vortex.kinds[name]
        unit.env[name] = vortex.env[name]
    for name, n in (('slam', np), ('sfea', np), ('eyelat', 3), ('eyelon', 3)):
        unit.env[name] = Array((n,), 'r')
    for i, (lat, lon) in enumerate(places, 1):
        unit.env['slam'][i], unit.env['sfea'][i] = lon * c['deg2rad'], lat * c['deg2rad']
    source = piece('wind', r'^ +SUBROUTINE NWS20GET', r'^ +END SUBROUTINE NWS20GET')
    lines = iter(rows)
    form27 = form(source, 27)
    unit.env['read_'] = lambda label: read_line(form27, next(lines))
    source, n = re.subn(r'^         i=0\n         DO .*?^992 +continue\n         num_entry=i\n', f'         num_entry={len(rows)}\n', source, flags=re.S | re.M)
    assert n == 1
    keep = re.findall(r'\w+', re.sub(r'\n {5}&', '', source[:source.index('LOG_SCOPE')]))
    keep = {k.lower() for k in keep} - {'wvnx', 'wvny', 'press', 'timeloc'}
    code.append(unit.routine(source, 'nws20get', keep))
    out = []
    u, v, p = (Array((np,), 'r') for _ in range(3))
    for hour in times:
        unit.env['nws20get'](u, v, p, hour * 3600.0)
        out.append([[u[i], v[i], p[i] / 100] for i in range(1, np + 1)])
    return out


def row(number, time, hour, lat, lon, wind, pressure, threshold, radii, peak, name):
    """A best-track row, by the character positions of format 22."""
    ns, ew = 'NS'[lat < 0], 'EW'[lon < 0]
    return (f'AL, {number:02d}, {time},   , BEST,{hour:4d}, {round(abs(lat) * 10):3d}{ns}, {round(abs(lon) * 10):4d}{ew}, {wind:3d}, {pressure:4d}, HU, '
            f'{threshold:3d}, NEQ, ' + ', '.join(f'{r:4d}' for r in radii) + f', 1008,  300, {peak:3d},   0,   0,   L,   0,    ,   0,   0, {name:>10}, D,')


def from_file(path, first, last):
    out, start = [], None
    for line in open(path):
        when = line[8:18]
        if line[24:28] == 'BEST' and first <= when <= last:
            now = datetime.datetime.strptime(when, '%Y%m%d%H')
            start = start or now
            out.append(line[:29] + f'{int((now - start).total_seconds() // 3600):4d}' + line[33:].rstrip())
    return out


def beryl(first, last):
    """Only 34-knot radii, and winds near that, so that motion often leaves no room for the wind at the radius."""
    out, start = [], None
    for r in csv.DictReader(open('data/beryl_processed_v2.csv')):
        now = datetime.datetime.fromisoformat(r['datetime_utc'])
        if not first <= now.strftime('%Y%m%d%H') <= last:
            continue
        start = start or now
        radii = [round(float(r[f'radius_of_34_kt_winds_{q}_m'] or 0) / 1852) for q in ('ne', 'se', 'sw', 'nw')]
        out.append(row(2, now.strftime('%Y%m%d%H'), int((now - start).total_seconds() // 3600), float(r['latitude']), float(r['longitude']),
                       round(float(r['maximum_sustained_wind_mps']) * 3600 / 1852), round(float(r['minimum_pressure_hpa'])), 34, radii,
                       round(float(r['radius_of_maximum_winds_m']) / 1852), 'BERYL'))
    return out


# Southern hemisphere; no radii at all; one, two and three quadrants; a storm that stands still.
SOUTH = [row(1, '2024011000', 0, -15.0, 120.0, 30, 1002, 0, (0, 0, 0, 0), 60, 'TEST'),
         row(1, '2024011006', 6, -15.4, 119.1, 45, 992, 34, (0, 60, 0, 0), 40, 'TEST'),
         row(1, '2024011012', 12, -15.9, 118.3, 60, 980, 34, (0, 90, 75, 0), 30, 'TEST'),
         row(1, '2024011012', 12, -15.9, 118.3, 60, 980, 50, (0, 35, 0, 0), 30, 'TEST'),
         row(1, '2024011018', 18, -16.5, 117.8, 90, 958, 34, (80, 120, 105, 0), 20, 'TEST'),
         row(1, '2024011018', 18, -16.5, 117.8, 90, 958, 50, (40, 55, 45, 30), 20, 'TEST'),
         row(1, '2024011018', 18, -16.5, 117.8, 90, 958, 64, (20, 30, 25, 0), 20, 'TEST'),
         row(1, '2024011100', 24, -16.5, 117.8, 95, 955, 34, (80, 120, 105, 65), 20, 'TEST'),
         row(1, '2024011100', 24, -16.5, 117.8, 95, 955, 50, (40, 55, 45, 30), 20, 'TEST'),
         row(1, '2024011100', 24, -16.5, 117.8, 95, 955, 64, (20, 30, 25, 15), 20, 'TEST')]

if __name__ == '__main__':
    storms = {
        'Helene 2024': from_file('data/observations/helene-2024-track.dat', '2024092412', '2024092712'),
        'Milton 2024': from_file('data/bal142024.dat.txt', '2024100506', '2024101018'),
        'Beryl 2024': beryl('2024062800', '2024062912'),
        'southern hemisphere': SOUTH,
    }
    cases = []
    for name, rows in storms.items():
        finished = prepare(rows)
        last = int(rows[-1][29:33])
        centers = {int(r[29:33]): (int(r[34:38]) / 10 * (-1 if r[38] == 'S' else 1), int(r[40:45]) / 10 * (-1 if r[45] == 'W' else 1)) for r in rows}
        # The model moves on by one fix at most in each call, so every six hours has a time.
        times = sorted({0, 1, 2.5, *range(3, last, 5), *centers})
        offsets = [(0.004, 0), (0.1, 0.1), (0.3, -0.4), (-0.6, 0.5), (-0.5, -0.9), (1.5, 0), (0, 2.2), (3.0, -3.5), (-4.5, 1.0)]
        places = [(round(a + dy, 3), round(b + dx, 3)) for k, (a, b) in enumerate(centers.values()) for dy, dx in offsets[k % 3::3]]
        values = model(finished, times, places)
        cases.append({'storm': name, 'rows': rows, 'finished': finished, 'places': places,
                      'values': [{'hour': h, 'eastNorthPressure': v} for h, v in zip(times, values)]})
        print(name, len(rows), 'rows,', len(times) * len(places), 'values')
    json.dump({'source': 'ADCIRC commit 452678a, wind/aswip.F, wind/vortex.F, src/wind.F and src/global.F, by '
                         'scripts/make_generalized_reference.py. Winds in m/s, pressure in hPa', 'cases': cases},
              open('tests/reference/generalized.json', 'w'), separators=(',', ':'))
    if '--show' in sys.argv:
        print('\n\n'.join(code))
