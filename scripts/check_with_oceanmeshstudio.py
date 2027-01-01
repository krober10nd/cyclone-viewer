"""Reads best-track files written by this project with OceanMeshStudio, as a surge-model setup would.

  python scripts/check_with_oceanmeshstudio.py /path/to/OceanMeshStudio FILE...

Prints one line of JSON for each file. Also reads each row by ADCIRC's fixed columns (the format
statement in readBestTrackData, src/nws08.F90) and stops if the two readings differ.
"""
import json
import sys

import numpy as np
from make_reference import load_wind


def adcirc_rows(path):
    """(8x,i4,i2,i2,i2,6x,a4,2x,i3,1x,i4,a1,2x,i4,a1,2x,i3,2x,i4,47x,i3,2x,i3); repeated hours are skipped."""
    num = lambda s: int(s) if s.strip() else 0
    out, seen = [], None
    for s in open(path):
        s = s.rstrip("\n").ljust(170)
        stamp, kind = s[8:18], s[24:28]
        assert kind == "BEST", f"technique is not where ADCIRC reads it: {s[:60]!r}"
        if stamp == seen:
            continue
        seen = stamp
        lat, ns, lon, ew = num(s[34:38]), s[38], num(s[41:45]), s[45]
        assert ns in "NS" and ew in "EW", s[:60]
        out.append((lat / 10 * (-1 if ns == "S" else 1), lon / 10 * (-1 if ew == "W" else 1),
                    num(s[48:51]), num(s[53:57]), num(s[109:112])))
    return out


if __name__ == "__main__":
    wind = load_wind(sys.argv[1])
    for path in sys.argv[2:]:
        t = wind.read_best_track(path)
        rows = adcirc_rows(path)
        ours = list(zip(t.lat, t.lon, *(np.nan_to_num(v) for v in (t.vmax_kt, t.pc_mb, t.rmax_nm))))
        assert np.allclose(rows, ours), f"{path}: the fixed-column and comma readings differ"
        print(json.dumps(dict(times=len(t.times), rows=sum(map(len, t.lines)), max_wind_kt=float(np.nanmax(t.vmax_kt)),
                              min_pressure_hpa=float(np.nanmin(t.pc_mb)), name=t.name)))
