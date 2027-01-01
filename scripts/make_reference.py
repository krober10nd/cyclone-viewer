"""Writes the expected values in tests/reference/. Nothing here uses the code under test.

  python scripts/make_reference.py /path/to/OceanMeshStudio

Times, positions, winds, pressures and radii of maximum winds come from OceanMeshStudio's
read_best_track, and the sample fort.22 from its write_fort22_track. Counts come from splitting lines at commas. Needs numpy.
"""
import collections
import datetime as dt
import importlib.util
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA, OUT = ROOT / "data", ROOT / "tests" / "reference"


def load_wind(studio):
    spec = importlib.util.spec_from_file_location("wind", Path(studio) / "oceanmeshstudio" / "wind.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["wind"] = module
    spec.loader.exec_module(module)
    return module


def track_reference(wind, path):
    """One entry for each time, in knots, hectopascals, nautical miles and degrees."""
    t = wind.read_best_track(path)
    num = lambda v: None if math.isnan(v) else float(v)
    return [
        dict(time=f"{t.times[i]:%Y-%m-%dT%H:%M:00.000Z}", latitude=float(t.lat[i]), longitude=float(t.lon[i]),
             wind_kt=num(t.vmax_kt[i]), pressure_hpa=num(t.pc_mb[i]), rmw_nm=num(t.rmax_nm[i]))
        for i in range(len(t.times))
    ]


def counts(path):
    rows = [[c.strip() for c in ln.split(",")] for ln in path.read_text().splitlines() if ln.strip()]
    zero = lambda r: not r[6].strip("0NS") and not r[7].strip("0EW")
    placed = [r for r in rows if not zero(r)]
    with_radii = [r for r in placed if r[11] in ("34", "50", "64") and any(c not in ("", "0") for c in r[13:17])]
    track = lambda r: (r[4],) if r[4] == "BEST" else (r[4], r[2])
    return dict(rows=len(rows), no_position=len(rows) - len(placed), tracks=len({track(r) for r in placed}),
                fixes=len({(r[4], r[2], int(r[5] or 0)) for r in placed}),
                radii_rows=dict(sorted(collections.Counter(r[11] for r in with_radii).items())))


if __name__ == "__main__":
    wind = load_wind(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    for name, file in (("milton", "bal142024.dat.txt"), ("alberto", "bal012024.dat.txt")):
        (OUT / f"{name}.json").write_text(json.dumps(track_reference(wind, DATA / file), indent=1) + "\n")
    period = dt.datetime(2024, 10, 5, 6), dt.datetime(2024, 10, 10, 12)
    wind.write_fort22_track(OUT / "milton-fort22.txt", wind.read_best_track(DATA / "bal142024.dat.txt"), *period, overwrite=True)
    files = ("bal142024.dat.txt", "bal012024.dat.txt", "aal162004.dat")
    (OUT / "counts.json").write_text(json.dumps({f: counts(DATA / f) for f in files}, indent=1) + "\n")
