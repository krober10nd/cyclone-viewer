# Design

## Context

See `proposal.md` for the errors that prompt this change. The constraints on the approach:

- The 2025 code mixes parsing, state and map drawing in one 9617-line script with 35
  functions defined more than once, so its parts cannot be tested or reused alone.
- ADCIRC's symmetric vortex reads best-track rows by fixed character position, so moving
  a comma by one character breaks a file that still looks correct.
- OceanMeshStudio already reads best tracks and writes them to `fort.22` with the rows
  unchanged. Files from this library have to pass through it.

## Goals / Non-Goals

**Goals:**

- One library used by the command line, the map editor and the ADCIRC export.
- No loss between reading and writing, shown by tests on real files.
- Expected test values that come from somewhere other than this code.

**Non-Goals:**

- Any interface, map, command line or ADCIRC export.
- Changing valid times, or adding and removing fixes. The model allows for it, but the
  editing rules belong with the map editor.
- Estimating missing values, such as pressure from wind. If this is added later, the
  result has to be marked as an estimate.

## Decisions

### Rebuild in TypeScript and leave the old application running

The library is written new in `src/core/`. The 2025 application moves to `legacy/`.

- *Repairing the old script in place*: rejected. Later duplicate definitions silently
  override earlier ones, so a correct fix can have no effect.
- *Python core*: it would share code with OceanMeshStudio, but the map editor needs the
  same logic in the browser, and two implementations would drift apart.

### Node's own test runner instead of Vitest

Node 22 runs TypeScript and tests without added packages. The library then has no runtime
dependency and only two development ones, for type checking. The map editor can still use
Vite, and can add Vitest if browser tests need it.

### Keep the source row beside the parsed values

Each fix keeps its original rows, line numbers and field positions. An unedited row is
written from that text. An edited field is formatted into its original width.

- *Rebuilding every row from parsed values*: rejected. Files differ in trailing fields,
  padding and user-defined sections, and each difference would be a silent change.

### Store metres, metres per second and hectopascals

Custom files already use these units, and names carry them (`maxWindMps`). Conversion
happens in the file readers and writers only. Intensity checks round to the nearest knot
first: in the Beryl file, comparing unrounded values misses 12 of 75 fixes at or above
50 knots, because 50 knots was converted there with a shortened factor.

- *Storing knots and nautical miles*: natural for best tracks, but custom files would then
  lose their original digits.

### Three states for every optional value

A value is given, zero or missing, and missing is `null`, never `NaN` or 0. For radii, a
zero beside nonzero quadrants means the threshold is not reached there. Four zeros mean
the row carries no radii.

### Spherical geometry

Great-circle formulas on a sphere replace the flat approximation. That approximation is
out by up to 2.7 km for Milton's 220 nautical mile radius and 7.7 km for 270 nautical
miles at 45 degrees north. An ellipsoid would change a distance by about half a percent
at most, or 1 nautical mile in 200. Milton's radii are given in steps of 5, so that is
not worth a dependency.

### Edits are a list beside the original

A track is its source plus an ordered list of edits. This gives original-versus-edited
comparison, revert, and later undo, from one structure.

### Exact column names, with a table of accepted names

| Quantity | Accepted names |
|---|---|
| Position | `latitude`, `lat`; `longitude`, `lon` |
| Time | `datetime_utc`, or `year_utc`, `month_utc`, `day_utc`, `hour_utc` and optional `minute_utc` |
| Maximum wind | `maximum_sustained_wind_` + unit; `wind_speed` (m/s) |
| Central pressure | `minimum_pressure_hpa`; `mslp` (hPa) |
| Outer pressure | `environmental_pressure_hpa`; `enviromental_pressure_hpa`, as spelled in the Beryl file |
| Radius of maximum winds | `radius_of_maximum_winds_` + unit; `rmw` (m) |
| Outer radius | `radius_of_outer_closed_isobar_` + unit; `roci` (m) |
| Wind radii | `radius_of_34_kt_winds_ne_` + unit, likewise for 50 and 64 and each quadrant; `r34_ne` (m) |

### Field positions come from the format documentation

Positions follow the Naval Research Laboratory's description of the format
(https://science.nrlmry.navy.mil/atcf/docs/database/new/abrdeck.html), numbered from 1
there and in this project. Code names its fields and uses one table, so the
counting error behind the 2025 radius fault cannot recur in scattered indexes.

### Independent expected values

Expected times, positions, winds, pressures and radii of maximum winds for best tracks
come from OceanMeshStudio's `read_best_track`, saved as a small reference file. Counts of
rows and radii come from a separate script that only splits lines on commas.

### Validation depends on the vortex

Requirements come from ADCIRC's source (`src/nws08.F90`, commit 452678a), not only its
manual. The symmetric vortex uses a fixed background of 1013 hPa and ignores the track's
outer pressure, so a missing outer pressure matters only to the generalized vortex.

A missing pressure has to be an error for both. ADCIRC stops on a zero pressure in a
forecast row but not in a best-track row. There the formula gives a deficit of 1013 hPa.
Evaluated for Milton's first row, it gives 850 hPa, ADCIRC's lower limit, out to 5 times
the radius of maximum winds. That alone would raise the sea by about 1.7 m.

### Edits carry an origin and an uncertainty

The change `adjust-to-observations` will write corrections into tracks. They use the same
list of edits as manual ones, so that they can be inspected and reverted as a group.

## Risks / Trade-offs

- [Old agency files vary in width and field count] → Field positions are taken from each
  row. Rows that do not fit are reported, never guessed.
- [Best-track positions hold only 0.1 degree, about 11 km, more than Milton's 9 km radius
  of maximum winds] → Every rounding is reported. Custom files keep full precision.
- [Refusing files that the 2025 version accepted may annoy] → Each message names the
  column and the accepted names.
- [The 35 m/s motion limit and 6-hour gap are judgments] → Both are warnings, held in one
  place, and do not block export.
- [Winds from agencies that use 10-minute averages may be labeled wrongly] → Only United
  States basins and agencies are labeled 1-minute. Others are unknown until stated.

## Migration Plan

1. Move the 2025 files to `legacy/` in a commit of their own, so history follows them.
2. Add a notice to the README that exports from the 2025 version have known errors.
3. Build the library beside it. Nothing in `legacy/` uses it, so reverting this change is
   removing `src/` and `tests/` and undoing the move.
