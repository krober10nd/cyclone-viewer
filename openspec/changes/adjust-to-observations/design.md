# Design

## Context

See `proposal.md` for the purpose. "Assimilation" here means one weighted fit of a track
to observations. It has no forecast model, so nothing carries information forward in time
except an assumed smoothness. That is its main limit, and also why it is simple.

The vortex follows ADCIRC's `src/nws08.F90` (commit 452678a) with its default settings:
the Holland profile with its shape parameter limited to 1 to 2.5, a background pressure of
1013 hPa, and 1-minute winds reduced to 10-minute winds by 0.8928.

## Goals / Non-Goals

**Goals:**

- A better track for a surge run, with an honest statement of confidence.
- A calculation small enough to run while the user waits.
- The same method for the generalized vortex later, with more unknowns.

**Non-Goals:**

- A weather model, a cycling filter or a gridded wind analysis.
- Blending with background winds.
- Adjusting to water levels. A surge run links a track to a water level, so the fit would
  need either many ADCIRC runs or an emulator. The unknowns and the smoothness here could
  be reused for that later.

## Decisions

### One fit over the whole period

Find the corrections `x` that minimize

    J(x) = 1/2 x' B^-1 x  +  1/2 (y - H(x))' R^-1 (y - H(x))

- `x`: at each fix, shifts east and north, and the logarithms of the factors on maximum
  wind, pressure deficit and radius of maximum winds. Logarithms keep values positive.
- `B`: expected errors of the original track, correlated in time.
- `H`: the vortex at each station and time.
- `R`: expected errors of the observations, including what the vortex cannot represent.

It is solved by damped Gauss-Newton steps, in variables scaled by the square root of `B`.
In statistics this is a maximum posterior estimate. In weather analysis it is a
three-dimensional variational method with time as one of the dimensions.

- *Nudging each fix by hand-chosen weights*: simpler, but gives no uncertainty, and treats
  a distant station and a near one alike.
- *Ensemble Kalman filter*: suits a costly forward model. This one costs microseconds per
  station, so exact derivatives are cheaper than an ensemble and have no sampling noise.
  It becomes the better choice if water levels are added.

### Starting values for expected track error

| Quantity | Standard deviation |
|---|---|
| Position, each direction | 20 km |
| Maximum wind | 10 percent |
| Pressure deficit | 10 percent |
| Radius of maximum winds | 35 percent |
| Correlation time | 12 hours |

These are agreed starting guesses, not published values. They are settings. Later they
should depend on whether the track is a best track or a forecast, and on lead time.

### Weigh whole stations, not single readings

A station with poor exposure is wrong at every hour, so weighting single readings cannot
find it. Each station's own misfit sets a factor on its expected error, for wind and
pressure separately, and the fit is repeated until the factors settle.

### Allow for what the vortex cannot represent

Hourly readings at one station are not independent when the vortex shape is wrong, so they
count as fewer. The test below used 6 readings per independent one.

### Satellite winds enter as storm fixes, not as swaths

Decided on 1 January 2027, when satellites were brought into this change.

- Each pass gives wind radii by quadrant and, for radar and radiometers, the maximum wind and
  its radius. Fix files hold these for every kind of sensor in one text format, so that one
  reader serves all. Swath files need a large library to read, and differ by product.
- A wind radius is compared as a wind: the strongest vortex wind along the arc at that
  distance, against the threshold. This is smooth, and defined where the vortex never
  reaches the threshold.
- Sensors differ in averaging period and footprint. Both are in one table, `SENSORS`. A
  maximum wind is used only if the storm's ring is wider than the footprint.
- Scatterometers give 34-knot radii only, because they read low in stronger wind.
- All passes within 3 hours are weighed, and left out, as one source.
- Estimates from cloud patterns and temperature are not used: they do not measure wind.

The cost: single wind values, and sensors without fix files, are out of reach.

### Check on stations that were left out

Each station is left out in turn. If the adjusted track does not fit the omitted stations
better than the original, the adjustment is reported as unsupported and is not applied
unless the user insists.

## Evidence from a synthetic test

Scripts are in `experiment/`. The Milton best track from 2024-10-09 00:00 to 2024-10-10
18:00 (8 fixes) was the first guess. Sixty "true" storms were drawn from the expected
errors above, sampled hourly at 12 invented stations around Florida with errors of 2.5 m/s
and 1 hPa, then recovered. Errors are root mean square, at the fix of 2024-10-10 00:00.
Withheld wind is at 4 further points.

| Case | Position, km | Maximum wind | Radius of maximum winds | Withheld wind, m/s |
|---|---|---|---|---|
| No adjustment | 29.4 | 10.8 % | 33.1 % | 4.06 |
| 12 stations | 1.2 | 1.3 % | 4.8 % | 0.42 |
| 12 stations, pressure only | 2.1 | 2.3 % | 7.3 % | 0.82 |
| 3 stations | 1.8 | 2.4 % | 9.3 % | 1.11 |
| 3 stations, more than 150 km from the track | 9.2 | 2.5 % | 12.1 % | 1.41 |
| One of 12 stations bad | 5.2 | 5.8 % | 18.5 % | 1.57 |
| The same, weighing readings | 4.7 | 4.9 % | 16.9 % | 1.35 |
| The same, weighing stations | 3.1 | 3.0 % | 10.1 % | 0.88 |
| One of 3 stations bad, weighing stations | 8.9 | 8.9 % | 42.9 % | 2.86 |
| True storm asymmetric, plain fit | 5.6 | 7.5 % | 7.8 % | 1.80 |
| True storm asymmetric, weighing stations | 4.7 | 8.8 % | 8.7 % | 1.84 |

The asymmetric cases have their own starting error in withheld wind, 5.05 m/s. Each fit
took about 0.1 seconds or less.

What it shows:

- Pressure alone recovers most of the correction. That is useful, because trees, buildings
  and sensor height affect wind much more than pressure.
- The first rows are flattering, because the true storm had exactly the assumed shape.
- With an asymmetric storm, the error in maximum wind barely improves. This is the case
  for the generalized vortex.
- In that case a plain fit claims 4.2 times less error than it has. Weighing stations and
  counting fewer independent readings reduces this to 1.8. It is still overconfident.
- With 3 stations and one of them bad, the radius of maximum winds got worse: 43
  percent, against 37 before adjustment for those draws. The check on omitted stations has to catch this.

This is not evidence of skill on a real storm. The next section is a first step.

## Evidence from Hurricane Dorian

Dorian passed five buoys between 15:00 on 5 September and 13:00 on 6 September 2019. The
official track was compared with them, and then refitted five times, each time without one
buoy. Scripts are `experiment/fit.py` and `experiment/more.py`, data are in
`data/observations/`, and the settings are the starting values above.

Root mean square error at the buoy that was left out:

| Buoy left out | Pressure, hPa | Wind, m/s |
|---|---|---|
| 41004, first on the path | 4.8 to 2.8 | 5.9 to **7.2** |
| 41013 | 6.0 to 1.9 | 6.1 to 4.0 |
| 41037 | 5.1 to 1.3 | 6.4 to 3.4 |
| 41064 | 4.4 to 1.3 | 7.7 to 4.1 |
| 41025, last on the path | 3.2 to 3.0 | 7.2 to 4.7 |
| **All** | **4.8 to 2.2** | **6.7 to 4.9** |

When errors were added to the track on purpose, the same buoys brought its position from
29 km to 9 km of the official one, and its central pressure from 6.2 to 1.7 hPa.

What it shows:

- The method works on real readings between buoys. Beyond the first and last buoy it helps
  little, and at 41004 the wind got worse. The check on omitted stations caught this.
- **The fit lowers the maximum wind by about 20 knots**, from 90 to 70 at 00:00 on
  6 September. This is not a better estimate of intensity. In this vortex the maximum wind
  also sets how sharply pressure falls toward the centre. Dorian was broad, so the fit
  lowers the wind until the shape parameter reaches ADCIRC's lower limit of 1.
- With the wind held at the official value, there is no gain: 5.3 hPa and 7.8 m/s.
- The strongest buoy winds, as 1-minute winds at 10 m, were 53 to 72 knots. That is nearer
  the fitted wind than the official one. But buoys can read low in high seas, and may have
  missed the strongest part.

Limits: one storm, one setting of expected errors, one assumed sensor height. The official
track had probably used these buoys already, so this is a test of the vortex and the fit
more than of the track.

### Consequence for the design

An adjusted maximum wind SHALL be labeled as the value that suits this vortex, not as the
storm's intensity, and shown beside the original. It is fitted unless the user asks to keep
it, because holding it makes the result worse at omitted buoys, and because satellites are
meant to correct intensity as well as structure.

## Evidence from three storms

The built library was run on Dorian (5 buoys, 3 satellite passes), Ike (3 buoys and an oil
platform) and Helene (2 buoys, 7 satellite sources). Results are in
`docs/adjusting-to-observations.pdf`, and `scripts/adjustment_cases.ts` and
`experiment/recover.ts` repeat them. In short:

- Supported for Dorian and Ike. Not supported for Helene, whose official track already
  agrees with its radar passes to within 2 to 4 m/s.
- Buoys correct position and pressure. Radar corrects maximum wind and size: for Helene, with
  errors added on purpose, from 11 to 7 percent and from 38 to 17 percent.
- These numbers differ a little from the first trial above, because readings more than 300 km
  from the center are now left out.

## Risks / Trade-offs

- [Station wind over land or at the wrong height is biased low] → Pressure is used first.
  Wind is corrected for height, averaging period and exposure, or excluded if unknown.
- [Uncertainty is understated when the storm is asymmetric] → The report says so, and
  compares the stated error with the misfit at omitted stations.
- [The original track already used some of the same observations] → For a final best track
  this counts data twice. Expected track errors stay wide, and the report notes it.
- [ADCIRC's formula could change] → The source version is recorded, and the vortex is
  tested against values from ADCIRC itself.
- [`fort.22` holds 0.1 degree, 1 knot and 1 nautical mile] → Rounding can exceed the
  stated uncertainty. The adjusted track is rechecked after rounding.
