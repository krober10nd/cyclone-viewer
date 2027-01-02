"""Follows what ADCIRC's symmetric vortex does with a fort.22 over a whole run.

  python scripts/follow_adcirc.py FORT22 "WIND LINE" RUN_DAYS [STEP_SECONDS [HOT_START_DAYS]]
  python scripts/follow_adcirc.py fort.22 "2024 10 05 00 1 0.9" 5.5

This is a translation, not ADCIRC. It follows readBestTrackData, NWS08INIT and
GetHollandStormData in src/nws08.F90 and TIMECONV in src/global.F, at commit 452678a, and stops
where they stop. It computes no winds. One detail is left out: ADCIRC places the storm with the
interpolation weight of the step before, so its position lags by one step. It shares no code with the library. Prints one line of JSON.
"""
import datetime as dt
import json
import math
import sys


class Stopped(Exception):
    """ADCIRC would have stopped here."""


def timeconv(year, month, day, hour):
    """Seconds since the start of this year, as in TIMECONV."""
    lengths = [31, 29 if year // 4 * 4 == year else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return (day - 1) * 86400 + hour * 3600 + sum(lengths[:month - 1]) * 86400


def integer(s):
    return int(s) if s.strip() else 0


def read(path, reference, run_days):
    """readBestTrackData, for BEST rows. The arrays are as long as the file, as in ADCIRC."""
    lines = open(path, newline="").read().split("\n")
    if lines[-1] == "":
        lines.pop()
    fixes, last = [], None
    for n, line in enumerate(lines, 1):
        s = line.ljust(170)
        technique = s[24:28].strip()
        if technique not in ("BEST", "OFCL", "CALM"):
            raise Stopped(f'line {n}: only "BEST", "OFCL", or "CALM" are allowed in the 5th column')
        assert technique in ("BEST", "CALM") and (technique == "BEST" or integer(s[30:33]) == 0), "this script follows BEST and dated CALM rows only"
        stamp = tuple(integer(x) for x in (s[8:12], s[12:14], s[14:16], s[16:18]))
        if stamp == last:
            continue
        last = stamp
        lat, lon = integer(s[34:38]) / 10, integer(s[41:45]) / 10
        fixes.append(dict(calm=technique == "CALM", time=timeconv(*stamp) - reference, lat=-lat if s[38] == "S" else lat, lon=-lon if s[45] == "W" else lon,
                          wind=integer(s[48:51]), pressure=integer(s[53:57]), rmw=integer(s[109:112])))
    if fixes[-1]["time"] < run_days * 86400:
        raise Stopped("The fort.22 file ends before RNDAY.")
    return fixes, len(lines)


def follow(path, wind_line, run_days, step=60.0, hot=0.0):
    year, month, day, hour = (int(v) for v in wind_line.split()[:4])
    fixes, size = read(path, timeconv(year, month, day, hour), run_days)
    at = lambda i: fixes[i - 1]["time"] if i <= len(fixes) else math.nan      # 1-based, and unset beyond the fixes
    i = 2
    begin = hot * 86400
    while not (at(i - 1) <= begin < at(i)):                                   # NWS08INIT at the start
        i += 1
        if i > size:
            raise Stopped("fort.22 does not contain times that correspond to the current model time")
    out = []
    for n in range(int(begin / step), int(run_days * 86400 / step) + 1):                  # GetHollandStormData at each step
        t = n * step
        if t > at(i):
            i += 1
            if i > size or i > len(fixes):
                raise Stopped("The simulation time has extended beyond the end of the meteorological dataset.")
        w = (t - at(i - 1)) / (at(i) - at(i - 1))
        assert 0 <= w <= 1, f"weight {w} at {t} s"
        if fixes[i - 2]["calm"] or fixes[i - 1]["calm"]:
            out.append([t, None, None, 0, 1013, math.inf])
            continue
        out.append([t] + [fixes[i - 2][k] + w * (fixes[i - 1][k] - fixes[i - 2][k]) for k in ("lat", "lon", "wind", "pressure", "rmw")])
    return out, dt.datetime(year, month, day, hour)


if __name__ == "__main__":
    step = float(sys.argv[4]) if len(sys.argv) > 4 else 60.0
    hot = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
    try:
        states, start = follow(sys.argv[1], sys.argv[2], float(sys.argv[3]), step, hot)
    except Stopped as error:
        sys.exit(f"ADCIRC would stop: {error}")
    low = min(states, key=lambda s: s[4])
    stamp = lambda s: f"{start + dt.timedelta(seconds=s[0]):%Y-%m-%d %H:%M}"
    print(json.dumps(dict(steps=len(states), start=[stamp(states[0]), *states[0][1:]], end=[stamp(states[-1]), *states[-1][1:]],
                          first_wind=next((stamp(s) for s in states if s[3] > 0), None), lowest_pressure=[stamp(low), low[4]], largest_wind=max(s[3] for s in states),
                          smallest_rmw=min(s[5] for s in states))))
