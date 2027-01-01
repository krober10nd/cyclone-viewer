# File formats

Stored values are in metres, metres per second, hectopascals, degrees and Coordinated
Universal Time. Files keep their own units, and conversion happens only on reading and
writing.

## Best tracks and forecasts

The comma-separated format of the Automated Tropical Cyclone Forecasting system, as
[described by the Naval Research Laboratory](https://science.nrlmry.navy.mil/atcf/docs/database/new/abrdeck.html).
Fields are numbered from 1.

| Field | Content | In the file | Used for |
|---|---|---|---|
| 1 | Basin | code | Identity |
| 2 | Cyclone number | number | Identity |
| 3 | Date and hour | year, month, day, hour | Time of a best-track row, start of a forecast |
| 4 | Minutes or sorting number | number | Minutes in BEST rows only |
| 5 | Technique | code | BEST is a best track, and anything else a forecast |
| 6 | Forecast hour | hours | Time of a forecast row |
| 7 | Latitude | tenths of a degree, N or S | Position |
| 8 | Longitude | tenths of a degree, E or W | Position |
| 9 | Maximum wind | knots | Intensity |
| 10 | Central pressure | hectopascals | Intensity |
| 11 | Development stage | code | Kept, not used |
| 12 | Wind threshold of this row | 34, 50 or 64 knots | Wind radii |
| 13 | Radius code | NEQ or AAA | AAA applies field 14 to all quadrants |
| 14 | Radius, northeast | nautical miles | Wind radii |
| 15 | Radius, southeast | nautical miles | Wind radii |
| 16 | Radius, southwest | nautical miles | Wind radii |
| 17 | Radius, northwest | nautical miles | Wind radii |
| 18 | Pressure of the last closed isobar | hectopascals | Outer pressure |
| 19 | Radius of the last closed isobar | nautical miles | Outer radius |
| 20 | Radius of maximum winds | nautical miles | Size |
| 21 | Gusts | knots | Kept with the fix |

Later fields are kept as text. The storm name is field 28.

### Zero and blank

- Zero or blank means "not given" for wind, pressures, radius of maximum winds, outer
  radius and gusts.
- A zero wind radius beside nonzero ones means that the quadrant does not reach the
  threshold. A blank one is missing. Four zeros mean that no radii are given.
- A row with latitude and longitude both zero has no position. It is reported, and kept in
  the file.

### Writing

Rows that were not edited are written from the text that was read. An edited field is
written into the same characters of the row, because ADCIRC's symmetric vortex reads by
character position. Values are rounded to 0.1 degree, 1 knot, 1 hectopascal and 1 nautical
mile, and each rounding of more than a hundredth of that step is reported. Position shifts
are reported from 1 m.

## Custom tracks

Comma-separated text with a header. Column names must match in full; case is ignored.
Columns with other names are kept, and listed as unused.

| Quantity | Accepted names |
|---|---|
| Latitude | `latitude`, `lat` |
| Longitude, from -180 to 360 | `longitude`, `lon` |
| Time | `datetime_utc`, or `year_utc`, `month_utc`, `day_utc`, `hour_utc` and optionally `minute_utc` |
| Maximum wind | `maximum_sustained_wind_` with a speed ending, `wind_speed` |
| Central pressure | `minimum_pressure_hpa`, `mslp` |
| Outer pressure | `environmental_pressure_hpa`, `enviromental_pressure_hpa` |
| Radius of maximum winds | `radius_of_maximum_winds_` with a length ending, `rmw` |
| Outer radius | `radius_of_outer_closed_isobar_` with a length ending, `roci` |
| Gusts | `wind_gust_` with a speed ending |
| Wind radii | `radius_of_34_kt_winds_ne_` with a length ending, `r34_ne`. Likewise for 50 and 64 knots, and for se, sw and nw |

Endings are `_m`, `_km` and `_nm` for lengths, `_mps` and `_kt` for speeds, and `_hpa` for
pressures. Short names such as `rmw` mean metres, metres per second or hectopascals when
they stand alone, and also accept an ending.

Times look like `2024-10-07 18:00:00`, with a space or `T`. Seconds are optional.

A file is refused, with the line or column named, if it has no times, a repeated time, an
unreadable value, two columns that disagree, or the form of a best track exported by the
2025 version. Where two columns disagree, the user can choose one. Its values then become
edits of the other, so the difference stays visible.
