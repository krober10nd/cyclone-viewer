# Roadmap

Each row is one OpenSpec change. Version 2.0.0 is changes 1 to 7. The application of 2025 was version 1.

| Order | Change | Result | State |
|---|---|---|---|
| 1 | `build-track-core` | Tested library that reads, checks, edits and writes tracks without loss | Built, in review |
| 2 | `export-symmetric-forcing` | ADCIRC `fort.22` for the symmetric vortex, plus a command line to inspect, check and convert tracks | Built, in review. Still to be tried in ADCIRC |
| 3 | `adjust-to-observations` | Track corrected toward gauge wind and pressure, then satellite winds, with uncertainty, for the symmetric vortex | Built, in review. Tried on Dorian 2019, Ike 2008 and Helene 2024 |
| 4 | `support-generalized-holland` | Export, wind calculation and adjustment for the Generalized Asymmetric Holland Model | Built, in review. Still to be tried in ADCIRC |
| 5 | `show-observations` | Viewer on a globe, working offline: observations by convention, first judgment, time series, infrared images, and the wind field before and after | Built, in review |
| 6 | `prepare-simulation` | `fort.22` and `fort.15` for a mesh, with the track clipped to it and time for the ramps | Built, in review. Still to be tried in ADCIRC |
| 7 | `guide-and-resume` | Projects that can be resumed, what new observations change, fitting to pressure or wind alone, visible conversions, a demonstration, and a limit at the current time | Built, in review |
| 8 | `build-map-editor` | Edit tracks in the viewer: select, drag, undo. Then `legacy/` is removed | Planned |
| 9 | `browse-forecasts` | Forecast files by start time and model, including ensembles. Until then the tool stops at the current time | Planned |
| 10 | `add-reference-layers` | Shapefile, GeoJSON and KML overlays with time-matched points | Planned |

Later candidates: families of perturbed tracks drawn from the adjustment's uncertainty,
and adjustment to water levels using surge model runs.

## Notes for change 2, from ADCIRC's source

Source: `src/nws08.F90` at commit 452678a (10 December 2026).

- Rows are read by fixed character position. Only BEST, OFCL and CALM are accepted.
- The hour is read but not the minute. A second BEST row in the same hour is skipped
  without a message, so rows between hours need an explicit rule.
- Wind radii, outer pressure and outer radius have no effect. The background is 1013 hPa.
- A zero pressure stops the run in a forecast row, but not in a best-track row.
- Maximum winds are taken as 1-minute averages by default, and multiplied by 0.8928 to
  give the 10-minute winds that drive the model.
- OceanMeshStudio already writes `fort.22` with the rows unchanged. The export should
  agree with it on the same storm.

## Possible additions to changes 4 and 5

- Observations: the storm center from radar passes, and satellite swaths from sensors
  that have no fix files.

## Time slider

Taken over from the November 2025 `refactor` branch: play, pause, a position slider and speeds
of 0.5, 1, 2 and 4. In the viewer it runs through the valid times of a track and stops at the
end. Change 9 uses it for whole forecast files.

## Dependencies

The 2025 application declared three packages and loaded five libraries from the web. The
`refactor` branch declared eight, which installed 441. There is none now.

| Was | Used for | Now or planned |
|---|---|---|
| Electron, electron-packager | Desktop window | Removed. The page opens in any browser |
| Vite and its helpers (`refactor`) | Building and serving | Not needed. The TypeScript compiler already writes browser modules |
| PapaParse | Comma-separated files | Replaced by the library's own reader |
| shpjs | Shapefiles | Change 10: a small reader for points, lines and polygons |
| html2canvas, easyPrint | Map screenshot | Change 8: the browser's own canvas export |
| Leaflet | Map | Replaced by a globe that is drawn directly, in change 5 |

Decided on 1 January 2027: a page that works offline in a browser is enough.
Without Electron, saving works as a download, or directly to a chosen file in browsers
that allow it. If a real desktop window is needed later, it can wrap the same folder.

## What happens to each 2025 feature

| Feature | Plan |
|---|---|
| Custom, best-track and forecast loading | Changes 1, 5 and 9 |
| Dragging position and radii, parameter sliders | Change 8 |
| Saffir-Simpson and Australian scales, unit switch, basemaps | Change 8 |
| Keyboard shortcuts | Change 5 |
| Automatic pressure when wind is edited | Change 8, off unless chosen |
| Map screenshot, saved view | Change 8 |
| Time slider from the `refactor` branch | Changes 5 and 9 |
| Shapefile, GeoJSON and KML layers | Change 10 |
| Desktop window | Dropped for a page that works offline, change 5 |
| GeoPackage layers | Dropped: the library was never loaded, so it never worked |
| Isochrone rings, hours 1 to 6 | Undecided: they assume the present speed in any forward direction |
