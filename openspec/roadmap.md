# Roadmap

Each row is one OpenSpec change. The symmetric vortex goes all the way from track to
adjusted `fort.22` first. The generalized vortex then reuses every part.

| Order | Change | Result | State |
|---|---|---|---|
| 1 | `build-track-core` | Tested library that reads, checks, edits and writes tracks without loss | Built, in review |
| 2 | `export-symmetric-forcing` | ADCIRC `fort.22` for the symmetric vortex, plus a command line to inspect, check and convert tracks | Built, in review. Still to be tried in ADCIRC |
| 3 | `adjust-to-observations` | Track corrected toward gauge wind and pressure, then satellite winds, with uncertainty, for the symmetric vortex | Built, in review. Tried on Dorian 2019, Ike 2008 and Helene 2024 |
| 4 | `support-generalized-holland` | Export, wind calculation and adjustment for the Generalized Asymmetric Holland Model | Planned |
| 5 | `build-map-editor` | New map editor: view, select, drag, undo, time slider, and compare with the original and with observations | Planned |
| 6 | `browse-forecasts` | Forecast files by start time and model, including ensembles | Planned |
| 7 | `add-reference-layers` | Shapefile, GeoJSON and KML overlays with time-matched points | Planned |
| 8 | `work-offline` | One folder that opens in a browser with no network and nothing to install; `legacy/` is removed | Planned |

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

## Notes for change 4

- ADCIRC's generalized model needs hours from the start of the run, then ADCIRC's own
  `aswip` preprocessor, and all available wind thresholds.
- The Beryl custom track has only 34-knot radii, so it is a useful hard case.
- Satellite wind radii by quadrant are already read in change 3, where they constrain only the
  symmetric vortex. Here they can adjust each quadrant.
- Possible additions: the storm center from radar passes, and satellite swaths from sensors
  that have no fix files.

## Notes for change 5

- **Time slider**, taken over from the November 2025 `refactor` branch: play, pause, a
  position slider and speeds of 0.5, 1, 2 and 4. There it steps through the forecast hours
  of a forecast file. Here it also steps through the valid times of a single track, and
  change 6 uses it for whole forecast files.
- In that branch it restarts from the beginning at the end. Whether to loop or stop is to
  be settled when the editor is specified.

## Dependencies

The 2025 application declared three packages and loaded five libraries from the web. The
`refactor` branch declared eight, which installed 441. The aim is one.

| Was | Used for | Now or planned |
|---|---|---|
| Electron, electron-packager | Desktop window | Removed. The page opens in any browser |
| Vite and its helpers (`refactor`) | Building and serving | Not needed. The TypeScript compiler already writes browser modules |
| PapaParse | Comma-separated files | Replaced by the library's own reader |
| shpjs | Shapefiles | Change 7: a small reader for points, lines and polygons |
| html2canvas, easyPrint | Map screenshot | Change 5: the browser's own canvas export |
| Leaflet | Map | Change 5: the one package to keep, unless drawing the map directly proves simple |

Decided on 1 January 2027: a page that works offline in a browser is enough.
Without Electron, saving works as a download, or directly to a chosen file in browsers
that allow it. If a real desktop window is needed later, it can wrap the same folder.

## What happens to each 2025 feature

| Feature | Plan |
|---|---|
| Custom, best-track and forecast loading | Changes 1, 5 and 6 |
| Dragging position and radii, parameter sliders | Change 5 |
| Saffir-Simpson and Australian scales, unit switch, basemaps, keyboard shortcuts | Change 5 |
| Automatic pressure when wind is edited | Change 5, off unless chosen |
| Map screenshot, saved view | Change 5 |
| Time slider from the `refactor` branch | Changes 5 and 6 |
| Shapefile, GeoJSON and KML layers | Change 7 |
| Desktop window | Dropped for a page that works offline, change 8 |
| GeoPackage layers | Dropped: the library was never loaded, so it never worked |
| Isochrone rings, hours 1 to 6 | Undecided: they assume the present speed in any forward direction |
