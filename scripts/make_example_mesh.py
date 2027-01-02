"""Makes data/example-mesh/, a coarse mesh of North Carolina's coast and a fort.15 for it, to try the program with.

THE DEPTHS AND TIDES ARE MADE UP. Results of a run with them mean nothing.

The files are written by OceanMeshStudio, so that they do not come from the code that reads them here:

    python3 scripts/make_example_mesh.py /path/to/OceanMeshStudio
"""
import json
import pathlib
import sys

import numpy as np

sys.path.insert(0, sys.argv[1])
from oceanmeshstudio.fort15 import make_f15, write_fort15  # noqa: E402
from oceanmeshstudio.io import write_fort14  # noqa: E402
from oceanmeshstudio.mesh import BoundaryString, Mesh  # noqa: E402

out = pathlib.Path('data/example-mesh')
out.mkdir(parents=True, exist_ok=True)
STEP = 0.25
west, east, south, north = -79.5, -73.0, 32.5, 37.0


def coast():
    """Outlines of data/coastline.json near the mesh."""
    rings = []
    for steps in json.load(open('data/coastline.json'))['rings']:
        ring = np.cumsum(np.array(steps).reshape(-1, 2), axis=0) / 100
        if (ring[:, 0].max() > west - 3 and ring[:, 0].min() < east + 3 and ring[:, 1].max() > south - 3 and ring[:, 1].min() < north + 3):
            rings.append(ring)
    return rings


rings = coast()
shore = np.vstack(rings)


def on_land(x, y):
    inside = False
    for ring in rings:
        a, b = ring, np.roll(ring, 1, axis=0)
        cross = (a[:, 1] > y) != (b[:, 1] > y)
        with np.errstate(divide='ignore', invalid='ignore'):
            at = (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0]
        inside ^= bool((cross & (x < at)).sum() % 2)
    return inside


nx, ny = round((east - west) / STEP) + 1, round((north - south) / STEP) + 1
xy = np.array([(west + i * STEP, south + j * STEP) for j in range(ny) for i in range(nx)])
km = np.array([np.min(np.hypot((shore[:, 0] - x) * np.cos(np.radians(y)), shore[:, 1] - y)) * 111.2 for x, y in xy])
land = np.array([on_land(x, y) for x, y in xy])
# A made-up shelf: 0.5 m per km to 100 km, and then steeply down to 3000 m.
depth = np.where(land, -np.minimum(km * 0.1 + 0.5, 10), np.where(km < 100, 2 + 0.5 * km, np.minimum(52 + 30 * (km - 100), 3000)))
node = lambda i, j: j * nx + i  # noqa: E731
tri = [t for j in range(ny - 1) for i in range(nx - 1)
       for t in ((node(i, j), node(i + 1, j), node(i + 1, j + 1)), (node(i, j), node(i + 1, j + 1), node(i, j + 1)))]
# Around the mesh, counterclockwise. Water is open, and the rest is land.
ring = [node(i, 0) for i in range(nx)] + [node(nx - 1, j) for j in range(1, ny)] + [node(i, ny - 1) for i in range(nx - 2, -1, -1)] + [node(0, j) for j in range(ny - 2, 0, -1)]
wet = [depth[n] > 0 for n in ring]
first = next(k for k in range(len(ring)) if wet[k] and not wet[k - 1])
ring, wet = ring[first:] + ring[:first], wet[first:] + wet[:first]
split = next(k for k in range(len(ring)) if not wet[k])
assert not any(wet[split:]), 'one open boundary is wanted'
mesh = Mesh(xy, np.array(tri), node_attrs={'depth': depth}, geographic=True, title='Example mesh of North Carolina. Depths are made up',
            boundaries=[BoundaryString('open', np.array(ring[:split])), BoundaryString('land', np.array([*ring[split - 1:], ring[0]]), ibtype=20)])
write_fort14(out / 'fort.14', mesh, overwrite=True, xy_fmt='%.4f', depth_fmt='%.1f')

f = make_f15(mesh, '2020-01-01', '2020-01-31', 10, constituents=['major8'], title='Example for Cyclone Viewer. Tides are made up', ramp_days=8)
f.boundary = f.potential
n = split
f.boundary_values = {r['name']: (np.full(n, round(a, 3)), np.full(n, 10.0)) for r, a in zip(f.boundary, (0.02, 0.07, 0.03, 0.1, 0.1, 0.45, 0.08, 0.02))}
f.harmonic = []
f.outge = (5, 20, 30, 360)
f.oute = (5, 20, 30, 36)
f.elev_stations = [(-75.7, 35.2, 'Cape Hatteras'), (-77.8, 34.2, 'Wrightsville Beach')]
f.extra_lines = ['Example', 'None', 'ADCIRC', 'None', 'None', 'Made-up depths and tides', 'None', 'CF', 'None', '2020-01-01 00:00:00 UTC']
write_fort15(out / 'fort.15', f, overwrite=True)
print(len(xy), 'nodes,', len(tri), 'elements,', split, 'open nodes')
