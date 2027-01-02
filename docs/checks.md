# Track checks

Each finding names a time, a quantity and a reason. An error makes the track unfit for the
chosen vortex. A warning does not. Checking never changes the track.

| Check | Grade | Limit | Why it matters |
|---|---|---|---|
| `time-order` | Error | Each time is later than the one before | Values between fixes are interpolated in time |
| `time-gap` | Warning | More than 6 hours | Landfall can fall inside the gap |
| `missing-value` | Error | Wind and central pressure. Radius of maximum winds too: always for the symmetric vortex, and at fixes without wind radii for the generalized one | See below |
| `no-pressure-deficit` | Error | Central pressure at or above 1013 hPa, which ADCIRC takes as background for both vortices | There is no pressure difference to drive the wind |
| `radii-order` | Error | A stronger wind reaches farther than a weaker one in the same quadrant | The profile cannot be fitted |
| `radii-order` | Error | For the generalized vortex: a 50- or 64-knot radius where the 34-knot one is missing | Nothing describes the outer wind |
| `radii-beyond-outer-isobar` | Warning | 34-knot radius beyond the last closed isobar | Often true of broad or changing storms, sometimes an error |
| `radii-above-intensity` | Warning | Radii for a threshold above the maximum wind | One of the two values is wrong |
| `radii-absent` | Warning | Wind reaches a threshold that has no radii | The generalized vortex has less to fit |
| `storm-motion` | Warning | More than 35 m/s between fixes | Usually a misplaced fix |

The 6-hour and 35 m/s limits are judgments. They are in one place, `LIMITS` in
`src/core/validate.ts`. Winds are compared with thresholds after rounding to whole knots.

## Missing central pressure

ADCIRC stops when a forecast row has a pressure of zero, but not when a best-track row
does. From its source (`src/nws08.F90`, commit 452678a), a zero gives a pressure deficit of
1013 hPa. For Milton's first row, the formula gives 850 hPa out to 5 times the radius of
maximum winds. That alone would raise the sea by about 1.7 m.
