# Spec Delta

## Purpose

Finds faults in a track that would stop a surge model or make its winds wrong, and tells the user which fix and which value to look at before anything is exported.

## ADDED Requirements

### Requirement: Findings are specific and graded
Each finding SHALL give the valid time, the quantity, the value and the reason, and SHALL be either an error, which makes the track unfit for the chosen vortex, or a warning. The user SHALL choose the symmetric or the generalized vortex. Checking SHALL NOT change the track.

#### Scenario: Track with warnings only
- **WHEN** a track has warnings and no errors
- **THEN** it is reported as fit for the chosen vortex, with the warnings listed

### Requirement: Times are checked
A repeated or decreasing valid time SHALL be an error. A gap of more than 6 hours between fixes SHALL be a warning.

#### Scenario: Gap in a best track
- **WHEN** the fix at 2024-10-08 06:00 is removed from the Milton best track
- **THEN** one warning reports a 12-hour gap from 2024-10-08 00:00 to 12:00

### Requirement: Values a vortex needs are checked
A missing maximum wind, central pressure or radius of maximum winds SHALL be an error for both vortices. A missing outer pressure SHALL be an error for the generalized vortex only, because the symmetric vortex does not read it.

#### Scenario: Milton before its pressure was recorded
- **WHEN** the Milton 2024 best track is checked for either vortex
- **THEN** there are exactly 4 errors, all for missing central pressure, from 2024-10-04 00:00 to 18:00

#### Scenario: No outer pressure
- **WHEN** a track that is otherwise complete has no outer pressure
- **THEN** it is fit for the symmetric vortex and unfit for the generalized vortex

### Requirement: Pressure deficit is checked
A central pressure equal to or above the vortex's background pressure SHALL be an error. The background is 1013 hPa for the symmetric vortex, as fixed in ADCIRC, and the track's outer pressure for the generalized vortex.

#### Scenario: Beryl as a weak disturbance
- **WHEN** the Beryl custom track is checked for either vortex
- **THEN** 8 fixes have this error, the first at 2024-06-26 00:00 with 1013 hPa for both pressures

### Requirement: Wind radii are checked against each other
In any quadrant, a higher threshold's radius greater than a lower threshold's SHALL be an error. A 34-knot radius beyond the radius of the last closed isobar SHALL be a warning.

#### Scenario: Radii out of order
- **WHEN** a fix has northeast radii of 60 nautical miles at 34 knots and 80 at 50 knots
- **THEN** an error names the northeast quadrant and both values

#### Scenario: Alberto's broad wind field
- **WHEN** the Alberto 2024 best track is checked
- **THEN** 2 fixes have the outer isobar warning, at 2024-06-20 00:00 and 06:00

### Requirement: Wind radii are checked against intensity
Radii for a threshold above the maximum wind SHALL be a warning. A maximum wind at or above a threshold with no radii for it SHALL also be a warning. The wind SHALL be rounded to the nearest knot before it is compared.

#### Scenario: Beryl has 34-knot radii only
- **WHEN** the Beryl custom track is checked
- **THEN** 41 fixes are reported with 34-knot radii while the wind is below 34 knots
- **AND** 75 fixes are reported without 50-knot radii and 51 without 64-knot radii

### Requirement: Storm motion is checked
A speed of more than 35 m/s between neighboring fixes SHALL be a warning that names both fixes.

#### Scenario: Misplaced fix
- **WHEN** one Milton fix is moved 10 degrees north
- **THEN** the steps into and out of that fix are both reported

#### Scenario: Ordinary motion
- **WHEN** the unedited Milton, Alberto and Beryl tracks are checked
- **THEN** there are no motion warnings
