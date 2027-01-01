# Proposal

## Why

Best tracks and forecasts are estimates, and surge near landfall is sensitive to small
errors in position, intensity and size. Stations near the storm measure wind and pressure
that can correct those estimates. Correcting a track by hand, one fix at a time, leaves no
record of how well the result is known.

## What Changes

- Read observations of wind and pressure at gauge stations, with their height, averaging
  period and expected error.
- Read satellite surface winds as wind radii, maximum wind and its radius.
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
- `observation-commands`: `compare` and `adjust` on the command line

### Modified Capabilities

None. `track-model` already allows for calculated edits with an uncertainty.

## Impact

- Depends on `build-track-core` and `export-symmetric-forcing`.
- New code in `src/core/`, and new commands to compare and adjust.
- The generalized vortex adds wind radii as adjustable values in change 4.
- Water levels are outside this change. See the design.

## Order of work

Gauges were built first and satellites second, both in this change, starting from the error
guesses in the design. No package is added, and nothing in the 2025 application is lost.

Water levels measured at the same gauges are a later change, because they need surge model
runs inside the fit. They can still be used to check the result.
