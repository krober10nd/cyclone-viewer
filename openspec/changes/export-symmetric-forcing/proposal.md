# Proposal

## Why

A checked track is only useful once a surge model can read it. The symmetric vortex in the
Advanced Circulation model (ADCIRC), meteorological option NWS 8, reads a track from
`fort.22` by fixed character position and accepts many faulty files without a message. This
change writes that file and refuses tracks that ADCIRC would misread.

## What Changes

- Write `fort.22` for the symmetric vortex from a best track, a forecast or a custom track,
  covering a stated run period.
- Refuse a track that ADCIRC would stop on or silently misuse, and say what to change.
- Read the finished file back by ADCIRC's own column positions before handing it over.
- Give the matching wind line for `fort.15`, and the setting needed for 10-minute winds.
- Add a command line with four commands: `inspect`, `check`, `convert` and `export`.

Nothing is run. The export prepares input for ADCIRC and does not start it.

## Capabilities

### New Capabilities

- `symmetric-forcing`: writing ADCIRC's symmetric vortex input from any track
- `command-line`: using the track library on files from a terminal

### Modified Capabilities

None.

## Impact

- New code in `src/core/adcirc/` and `src/cli/`. No new dependencies.
- Builds on `build-track-core`, which must be merged first.
- For an unedited best track, the file matches the one OceanMeshStudio writes for the same
  period, apart from spaces at the ends of lines.
