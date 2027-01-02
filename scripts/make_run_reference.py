"""Calculates tests/reference/run.json: what ADCIRC makes of the files that prepare writes.

NWS20GET of src/wind.F, turned into Python by scripts/fortran.py, reads the two fort.22 files of the
generalized vortex: of a whole run, and of a storm after a hot start. Tidal factors are from OceanMeshStudio.

    node src/cli/cyclone.ts prepare data/observations/dorian-2019-track.csv --mesh data/example-mesh/fort.14
        --control data/example-mesh/fort.15 --vortex generalized --out /tmp/one       (and --two-runs --out /tmp/two)
    python3 scripts/make_run_reference.py /path/to/adcirc /path/to/OceanMeshStudio /tmp/one/fort.22 /tmp/two/2-storm/fort.22
"""
import json
import sys

sys.path.insert(0, sys.argv[2])
from make_generalized_reference import model
from oceanmeshstudio import tides

places = [[35.2, -75.7], [34.0, -77.5], [33.0, -75.0], [36.5, -74.0]]
# The model moves on by one fix at most in each call, so every fix has a time.
hours = {'whole': [0, 0.5, 1, 1.5, 2, 2.5, 100, 311.9, 312, *range(313, 359, 3), 358.9], 'storm': [0, *range(1, 47, 3), 46.9]}
runs = {}
for name, path in zip(hours, sys.argv[3:5]):
    rows = open(path).read().rstrip('\n').split('\n')
    runs[name] = {'rows': rows, 'values': [[h, v] for h, v in zip(hours[name], model(rows, hours[name], places))]}
names = 'SSA 2Q1 Q1 RHO1 O1 P1 K1 J1 2N2 MU2 N2 NU2 M2 LDA2 T2 S2 K2 MN4 M4 MS4 M6 S4'.split()
factors = []
for start, end in [('2019-08-23T00:00', '2019-09-06T23:00'), ('2008-08-27T06:00', '2008-09-14T00:00'),
                   ('2024-09-09T12:00', '2024-09-27T18:00'), ('1997-01-01T00:00', '1997-02-01T00:00')]:
    factors.append({'start': start, 'end': end, 'rows': [[r['name'], r['freq'], r['f'], r['eq']] for r in tides.tide_fac(start, end, names, 35.0)]})
json.dump({'source': 'ADCIRC commit 452678a, src/wind.F, and OceanMeshStudio, by scripts/make_run_reference.py. Winds in m/s, pressure in hPa',
           'places': places, 'runs': runs, 'tides': factors}, open('tests/reference/run.json', 'w'), separators=(',', ':'))
