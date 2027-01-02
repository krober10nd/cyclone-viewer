# Surge forcing

`export` writes `fort.22` for the symmetric vortex (meteorological option NWS 8), and with
`--vortex generalized` for the Generalized Asymmetric Holland Model (NWS 20). The rules come from ADCIRC's
source at commit 452678a (10 December 2026).

# Symmetric vortex, NWS 8

## What ADCIRC uses

Time, position, maximum wind, central pressure and radius of maximum winds. Forward speed
is worked out from the positions.

It ignores wind radii, outer pressure, outer radius and gusts. Its background pressure is
always 1013 hPa. If a storm's surroundings are at 1008 hPa, ADCIRC's pressure deficit is
therefore 5 hPa larger than the real one.

## What is written

- Fixes inside the run, and one on each side of it.
- Best tracks: the rows as they were read, with edits applied.
- Forecasts and custom tracks: each fix as a BEST row at its own time. An unknown basin and
  number are written as XX and 00, which ADCIRC does not read.

## What is refused

| Case | Why |
|---|---|
| The track does not cover the run | ADCIRC stops |
| Missing wind, pressure or radius of maximum winds | ADCIRC uses a zero as if it were real |
| Pressure at or above 1013 hPa | There is no deficit |
| A value that rounds to zero | `fort.22` holds whole knots and nautical miles |
| A run across New Year | ADCIRC counts each row's time from the start of its own year |
| Winds averaged over other than 1 or 10 minutes | ADCIRC knows only these two |
| Rows whose fields are not at ADCIRC's character positions | ADCIRC would read other numbers |

## What is noted

- Fixes between hours are left out, because ADCIRC ignores minutes. **If one of them is
  landfall, compare the track on either side of it.**
- A track that ends exactly with the run may stop ADCIRC at its last step.
- Winds of unknown averaging period are taken as 1-minute averages. Use `--averaging 10`
  for 10-minute winds.

## In `fort.15`

- Set NWS to 8, and use the wind line and run length that `export` prints.
- The wind line has six values. With waves or ice, add ADCIRC's time intervals after them.
- For 10-minute winds, add the printed `&nws08Control` line at the end.

# Generalized Asymmetric Holland Model, NWS 20

The file is finished. ADCIRC's preprocessor `aswip` is not needed, because its work is done
here. `--preprocessor-input PATH` also writes the file that `aswip` would read, so that the
two can be compared.

- **ADCIRC uses** time, position, maximum wind, central pressure and the wind radii at 34, 50
  and 64 knots. The radius of maximum winds counts only at a fix without wind radii.
- **It ignores** outer pressure, outer radius and gusts. The background is 1013 hPa here too.
- **Refused:** 10-minute winds, a run that does not start at a fix, more than 999 hours, a
  track across the date line, a 50- or 64-knot radius without a 34-knot one, and a fix that no
  vortex fits.
- **Noted:** fixes without wind radii, quadrants that ADCIRC fills in, a pressure exponent
  above 2.5, edits without effect, and storms south of the equator, where `aswip` adds the
  motion as if winds turned counterclockwise.
- **In `fort.15`:** NWS 20 and the printed wind line. Its last three values are 1 for the
  file's format, 0.9 for the boundary layer, and 1 for the generalized vortex.

# Checking a file

`scripts/follow_adcirc.py` steps through a finished `fort.22` for the symmetric vortex as ADCIRC does, and shows
where the run would stop.
