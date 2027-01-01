# Tasks

## 1. Project setup

- [x] 1.1 Move the 2025 scripts, page, styles and package file to `legacy/` in one commit, and verify the page still opens from there and `git log --follow legacy/app.js` shows its history
- [x] 1.2 Add TypeScript in strict mode and Node's test runner, and verify type checking and a first test run both pass
- [x] 1.3 Add a check that `src/core` imports no browser, map or Electron module, and verify it fails on a deliberate bad import
- [ ] 1.4 Run type checks and tests on every push, and verify a run passes
- [x] 1.5 Update the README with the new purpose and a notice of the known export errors, and verify each error in `proposal.md` is listed

## 2. Independent reference values

- [x] 2.1 Write a script that saves times, positions, winds, pressures and radii of maximum winds for Milton and Alberto using OceanMeshStudio's `read_best_track`, and verify Milton gives 28 times, 150 knots and 901 hPa
- [x] 2.2 Save row, threshold and position counts for the three best-track files using a comma-splitting script, and verify them against the numbers in the specs
- [x] 2.3 Add small handmade files for cases the real data lacks (mixed techniques, minutes, damaged, contradictory and eastern-longitude rows), and verify each has a note of its expected result

## 3. Track model

- [x] 3.1 Implement units and conversions, and verify exact values for 1 knot and 1 nautical mile
- [x] 3.2 Implement the track, fix and threshold types with given, zero and missing values, and verify the `track-model` missing-value scenarios
- [x] 3.3 Implement longitude handling and averaging periods, and verify their scenarios, including 180 and 360 degrees
- [x] 3.4 Implement edits with origin and uncertainty, revert singly and by origin, and the list of edits, and verify that no edit changes another quantity

## 4. Best-track files

- [x] 4.1 Implement row reading from one field table, keeping source text and positions, and verify Milton's size parameters at 2024-10-07 18:00
- [x] 4.2 Group rows into fixes and tracks by technique and time, and verify Milton gives 28 fixes, and Otto 765 tracks and 8329 fixes
- [x] 4.3 Report unplaced, duplicate, damaged and contradictory rows, and verify Otto's 323 rows without positions and its duplicate at line 1241
- [x] 4.4 Compare Milton and Alberto with the reference values from task 2.1, and verify every fix agrees
- [x] 4.5 Write unedited rows from source text, and verify all three files return byte for byte
- [x] 4.6 Write edited fields in place and report rounding, and verify the Milton wind edit changes 3 rows with every comma in position
- [x] 4.7 Write custom tracks as best tracks, and verify OceanMeshStudio reads the Beryl result as 121 times
- [x] 4.8 Document the supported fields and the meaning of zero, and verify the field table matches the code's

## 5. Custom files

- [x] 5.1 Implement exact column matching with units, and verify the column-order, unit and refusal scenarios
- [x] 5.2 Implement time reading, and verify missing and disagreeing times are refused
- [x] 5.3 Detect conflicting columns and accept a choice, and refuse faulty 2025 exports, and verify with files in the form the 2025 version exported
- [x] 5.4 Write custom files with their own columns, and verify an unedited Beryl file returns with identical values and an edited wind survives
- [x] 5.5 Write best tracks as custom files, and verify Milton gives 28 rows and 12 radius columns
- [x] 5.6 Document accepted column names, and verify the list matches the code's

## 6. Wind radii geometry

- [x] 6.1 Implement great-circle distance, bearing and destination, and verify the four Milton positions in the spec
- [x] 6.2 Implement quadrant outlines with zero and missing quadrants, and verify every arc point is within 10 m of its radius
- [x] 6.3 Implement reading a radius from a handle, and verify outline and handle agree in all four quadrants
- [x] 6.4 Make coordinates continuous across 180 degrees, and verify with outlines and a track on both sides

## 7. Validation

- [x] 7.1 Implement findings with time, quantity, value, reason and grade, and verify checking leaves the track unchanged
- [x] 7.2 Implement the time, required-value and pressure checks, for each vortex, and verify 4 Milton errors, 8 Beryl pressure-deficit errors and the missing outer pressure scenario
- [x] 7.3 Implement the radii, intensity and motion checks, and verify the Alberto and Beryl counts in the spec
- [x] 7.4 Document each check, its limit and why it matters to a surge model, and verify every check in the code is listed

## 8. Integration checks

- [x] 8.1 Read, edit, check, write and reread each reference file through the public interface, and verify only the edits differ
- [x] 8.2 Read an edited Milton file with OceanMeshStudio, and verify 28 times and the edited values
- [x] 8.3 Map every scenario in the five specs to a named test, and verify none is missing
