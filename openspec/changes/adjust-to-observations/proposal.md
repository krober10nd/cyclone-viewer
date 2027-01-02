# Proposal

## Why

Best tracks and forecasts are estimates, and surge near landfall is sensitive to small
errors in position, intensity and size. Stations near the storm measure wind and pressure
that can correct those estimates. Correcting a track by hand, one fix at a time, leaves no
record of how well the result is known.

## What Changes

- Read observations of wind and pressure at gauge stations, with their height, averaging
  period and expected error.
- As a second step, read satellite surface winds.
- Calculate the wind and pressure that ADCIRC's symmetric vortex gives at each station,
  so that the track is fitted with the same formula that will drive the surge model.
- Compare a track with observations before changing anything.
- Adjust position, maximum wind, central pressure and radius of maximum winds to fit the
  observations, held close to the original track and smooth in time.
- Report the uncertainty of each adjusted value, and which values the observations could
  not improve.
- Test every adjustment on stations that were left out of it.
- Record adjustments as edits, so that they can be inspected, changed and reverted.

Adjustment is never automatic, and the original track is always kept.

## Capabilities

### New Capabilities

- `observation-files`: reading gauge and satellite observations and bringing them to a
  common height, averaging period and exposure
- `symmetric-vortex`: wind and pressure at any point and time, matching ADCIRC
- `observation-adjustment`: fitting a track to observations and reporting confidence

### Modified Capabilities

None. `track-model` already allows for calculated edits with an uncertainty.

## Impact

- Depends on `build-track-core` and `export-symmetric-forcing`.
- New code in `src/core/`, and new commands to compare and adjust.
- The generalized vortex adds wind radii as adjustable values in change 4.
- Water levels are outside this change. See the design.

## Order of work

Decided on 1 January 2027: gauges first, then satellites, starting from the error guesses
in the design.

1. **Gauges.** Wind and pressure measured at gauge stations. Each has a fixed position,
   and many give both values.
2. **Satellites.** Surface winds over the sea, where there are few stations. These need
   more care, described in the design.

Water levels measured at the same gauges are a later change, because they need surge model
runs inside the fit. They can still be used to check the result.
