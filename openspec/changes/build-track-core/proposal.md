# Proposal

## Why

Cyclone Viewer should prepare storm tracks for surge models, but the 2025 version changes
or loses the numbers a surge model depends on. A new map editor or ADCIRC export built on
those readers would inherit the errors, so the track library has to come first.

Errors confirmed by running the 2025 code on the files in `data/`:

| Error | Evidence |
|---|---|
| Radius of maximum winds is read from the gust column | Milton at 150 knots: 185 nautical miles instead of 5 |
| Southeast and northwest wind radii are drawn in each other's place | Beryl: the two differ by up to 70 nautical miles |
| 50- and 64-knot radii are discarded, and their rows become extra points | Milton: 28 times become 62 points |
| All wind radii in forecast files are discarded | Otto: 720 rows with radii, none kept |
| Edited wind is lost when an exported file is loaded again | Beryl: 74.6 m/s edited to 50 returns as 74.6 |
| Missing pressure is kept as 0 hPa | Milton: first 4 times |

## What Changes

- Add a track library, independent of the map, that holds one fix per time with every
  wind threshold, explicit units, and missing values kept apart from zeros.
- Read and write the best-track format without loss. Rows that were not edited come back
  exactly as they were.
- Read and write custom comma-separated tracks using exact column names with units.
- Compute wind quadrants on the sphere, by compass bearing, in both directions: radius to
  outline, and dragged handle to radius.
- Check a track for the faults that stop or spoil a surge run.
- Move the 2025 application unchanged to `legacy/`.
- **BREAKING**: a custom track without times is refused. The 2025 version assumed
  3 hours between points.
- **BREAKING**: columns are matched by name, not by fragment. A column called `y` or
  `speed` is no longer guessed to be latitude or wind.
- **BREAKING**: a file holding two different values for one quantity is refused. Edited
  files exported by the 2025 version are of this kind.

- **BREAKING**: files that the 2025 version exported from best tracks or forecasts are
  refused, because their radius of maximum winds is a gust.

There is no new interface and no ADCIRC export in this change. Those are changes 3 and 2
in `openspec/roadmap.md`.

## Capabilities

### New Capabilities

- `track-model`: what a track and a fix hold, their units, missing values, and edits
- `best-track-files`: reading and writing best-track and forecast files
- `custom-track-files`: reading and writing comma-separated tracks
- `wind-radii-geometry`: placing wind radii on the earth and reading them back
- `track-validation`: finding faults before a track reaches a surge model

### Modified Capabilities

None. The project has no specs yet.

## Impact

- New code in `src/core/` and tests in `tests/`. New TypeScript setup.
- Existing scripts, page and styles move to `legacy/`. The `data/` files stay in place.
- Results already exported from best tracks by the 2025 version carry gusts in the radius
  of maximum winds column. Any model run that used them should be checked.
- No change to OceanMeshStudio. Files written here must remain readable by it.
