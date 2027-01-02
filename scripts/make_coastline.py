"""Makes data/coastline.json from Natural Earth's 1:50 million coastline, which is in the public domain.

    python3 -I scripts/make_coastline.py ne_50m_coastline.geojson

The file is geojson/ne_50m_coastline.geojson of github.com/nvkelso/natural-earth-vector, commit ca96624a.
Each ring is a list of numbers in hundredths of a degree: longitude and latitude of its first point, then
the step to each next point.
"""
import json
import sys

lines = []
for feature in json.load(open(sys.argv[1]))['features']:
    g = feature['geometry']
    for line in [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']:
        points = [(round(x * 100), round(y * 100)) for x, y in line]
        lines.append([p for i, p in enumerate(points) if i == 0 or p != points[i - 1]])
rings = [l for l in lines if l[0] == l[-1]]
loose = [l for l in lines if l[0] != l[-1]]
while loose:  # Coasts that the file cuts into parts are joined end to end.
    ring = loose.pop()
    while ring[0] != ring[-1]:
        part = next((l for l in loose if ring[-1] in (l[0], l[-1])), None)
        if part is None:
            break
        loose.remove(part)
        ring += (part if part[0] == ring[-1] else part[::-1])[1:]
    if ring[0][1] < -8000:  # Antarctica is closed over the pole.
        ring += [(ring[-1][0], -9000), (ring[0][0], -9000)]
    rings.append(ring)
out = []
for ring in rings:
    ring = ring[:-1] if ring[0] == ring[-1] else ring
    if len(ring) < 3:
        continue
    steps = [*ring[0]]
    for (a, b), (c, d) in zip(ring, ring[1:]):
        steps += [c - a, d - b]
    out.append(steps)
json.dump({'source': 'Natural Earth 1:50 million coastline, public domain', 'rings': out}, open('data/coastline.json', 'w'), separators=(',', ':'))
print(len(out), 'rings,', sum(len(r) // 2 for r in out), 'points')
