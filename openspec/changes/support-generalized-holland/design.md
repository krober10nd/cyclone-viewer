# Design

## Context

Source: ADCIRC at commit 452678a (10 December 2026): `wind/aswip.F`, `wind/vortex.F` and
`NWS20GET` in `src/wind.F`. There is no Fortran compiler here, so `scripts/fortran.py`
translates the text of those routines into Python, and `scripts/make_generalized_reference.py`
runs them. The reference values therefore come from ADCIRC's text, not from this code.

## Decisions

**Do the preprocessor's work here.** A user then has one step less, and the fit needs it
anyway. The unfinished file can be written too, to compare with `aswip`.

**Two forms of the solution.** ADCIRC searches for the radius of maximum winds in steps down to
0.0001 nautical miles and stops refining the shape at 0.01. The export follows that exactly. The fit
uses the same equations solved to rounding error, because derivatives need it.

**Fit wind radii, and not the radius of maximum winds.** ADCIRC finds its own radius of maximum
winds wherever there are wind radii.

**Expected errors of wind radii: 25, 35 and 40 percent** at 34, 50 and 64 knots. Landsea and
Franklin (2013) surveyed the forecasters who make best tracks. For hurricanes with satellite and
aircraft data they gave 29.5, 23.4 and 15.9 nautical miles. Correlations of 0.5 between
neighboring quadrants and 0.7 between thresholds are guesses.

**One cost.** The fit used to change the weights of sources between rounds. With more unknowns
it could settle at different answers. Now a source's misfit counts in proportion up to what is
expected and as a logarithm beyond, which gives the same weights and one number to compare
answers with. The search starts twice, and the lower cost is taken.

**A gain counts from 2 percent.** Smaller gains at omitted sources are called none.

## What ADCIRC does that a user may not expect

- In `aswip`, one line for quadrants without a radius uses the sine for both components of the
  wind (`V_Vr = Vr*sin(h_dir)`). Followed, and worth reporting.
- `aswip` writes the letters of the last row read (N or S, E or W) on every row. Only matters
  where a track crosses the equator or 180 degrees. The latter is refused.
- `aswip` adds the storm's motion as if winds turned counterclockwise, also in the southern
  hemisphere. Followed, with a notice.
- Running sums of the radius of maximum winds in `NWS20GET` are not reset between calls. That
  affects only option NWS 30, which blends with other winds.

## Risks

- **No run in ADCIRC yet.** The file agrees with the source text, run in translation.
- **No second code for the generalized fit.** The symmetric fit has one.
