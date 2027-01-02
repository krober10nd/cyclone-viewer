# Proposal

## Why

A table of errors does not show whether a buoy is wrong or the track is. People who prepare
surge forcing decide that by looking: where the station is, which way the wind blew, and how
it changed. They also need to see what an adjustment did to the wind field before they use it.

## What Changes

- Judge every observation automatically, and let the user discard sources or single readings.
- Read airport weather reports, and infrared images in the shades of the Dvorak technique.
- Show the storm on a globe with wind barbs, shading, isobars, wind radii and observations.
- Show the wind field before and after an adjustment, and the difference.
- Show a time series of pressure, wind speed and direction for a station that is clicked.
- Write all of this as one page that works offline.

## Capabilities

### New Capabilities

- `observation-assessment`: a first judgment of each observation
- `infrared-imagery`: infrared images and the shades of the Dvorak technique
- `storm-viewer`: the page

### Modified Capabilities

- `observation-files`: airport weather reports, and discarding by name
- `observation-commands`: `assess`, `view` and `imagery`

## Impact

- Depends on `support-generalized-holland`.
- No package is added. Coastlines are 334 kB from Natural Earth, which is in the public domain.
- Compared with the 2025 application, tracks cannot be edited by hand on the map yet, and there
  are no street or satellite basemaps, which need a network. `legacy/` stays until the editor
  is built.
- This takes the time slider and the offline page from the changes `build-map-editor` and
  `work-offline`.
