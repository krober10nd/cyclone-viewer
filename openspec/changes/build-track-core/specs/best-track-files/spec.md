# Spec Delta

## Purpose

Reads and writes the comma-separated format of the Automated Tropical Cyclone Forecasting system, used for both best tracks and forecasts, without losing or moving any value.

## ADDED Requirements

### Requirement: Fields are read from their documented positions
The system SHALL read field 18 as the pressure of the last closed isobar, field 19 as its radius, field 20 as the radius of maximum winds and field 21 as gusts, counting from 1.

#### Scenario: Size parameters of Milton
- **WHEN** the Milton 2024 fix at 2024-10-07 18:00 is read
- **THEN** its outer pressure is 1006 hPa, its outer radius 150 nautical miles, its radius of maximum winds 5 nautical miles and its gusts 185 knots

### Requirement: Every wind threshold is kept
The system SHALL keep the radii of every 34-, 50- and 64-knot row, in best tracks and in forecasts.

#### Scenario: Forecast radii
- **WHEN** the Otto 2004 forecast file is read
- **THEN** the radii of its 698 34-knot rows and 22 50-knot rows with nonzero radii are all available

#### Scenario: Full-circle radius
- **WHEN** a row has the radius code AAA and a first radius of 75 nautical miles
- **THEN** all four quadrants of that threshold hold 75 nautical miles

### Requirement: Each row is classified by its own technique
The system SHALL decide from each row's technique field whether it is a best-track or forecast row, and SHALL accept files holding both.

#### Scenario: Mixed file
- **WHEN** a file holds rows with the techniques BEST and OFCL
- **THEN** it gives one best track and one forecast track for each start time, and no row is ignored

### Requirement: Valid times include minutes and forecast hours
The valid time of a best-track row SHALL include the minutes in field 4. The valid time of a forecast row SHALL be its start time plus the hours in field 6, and its field 4 SHALL NOT be read as minutes.

#### Scenario: Landfall row between hours
- **WHEN** a BEST row is dated 2024100900 with 30 in field 4
- **THEN** its valid time is 2024-10-09 00:30

#### Scenario: Technique number in a forecast row
- **WHEN** a forecast row is dated 2004112712 with 03 in field 4 and 24 in field 6
- **THEN** its valid time is 2004-11-28 12:00

### Requirement: Rows that cannot be placed are reported
The system SHALL report the line number and reason for every row that does not become part of a positioned fix. Other rows SHALL still be read.

#### Scenario: Guidance without a position
- **WHEN** the Otto 2004 forecast file is read, which has 323 rows with latitude and longitude both zero
- **THEN** those rows are reported as having no position, and no fix is placed at 0 degrees north, 0 degrees east

#### Scenario: Exact duplicate row
- **WHEN** the Otto 2004 forecast file is read, in which lines 1240 and 1241 are identical
- **THEN** they give one fix, and line 1241 is reported as a duplicate

#### Scenario: Damaged row
- **WHEN** one row of a best track has an unreadable latitude
- **THEN** its line number is reported and the remaining rows are read

### Requirement: Contradictory rows are refused
When two rows for the same technique, start time and valid time disagree on position, wind, pressure, or the radii of one threshold, the system SHALL refuse that track and name both lines. Other tracks in the file SHALL still be read.

#### Scenario: Two winds for one time
- **WHEN** the 34-knot row of a fix gives a wind of 115 knots and its 50-knot row gives 110 knots
- **THEN** the track is refused, and both line numbers and both winds are reported

### Requirement: Unedited rows are written exactly as read
Writing a track back to best-track format SHALL reproduce every unedited row character for character, in the original order.

#### Scenario: Round trip without edits
- **WHEN** the Milton 2024 best track is read and written with no edits
- **THEN** the two files are identical

### Requirement: Edited rows keep their column positions
Writing an edited fix SHALL change only the edited fields, in every row of that time, and SHALL keep each field at its original character position.

#### Scenario: Wind changed at one time
- **WHEN** Milton's wind at 2024-10-09 18:00 is changed from 115 to 125 knots and the track is written
- **THEN** only the wind field differs in the 3 rows for that time, and the other 59 rows are identical
- **AND** every comma is at the same character position as before

### Requirement: Rounding on writing is reported
Best-track format holds positions to 0.1 degree, winds to 1 knot and radii to 1 nautical mile. The system SHALL report each edited value that rounding changes, and by how much.

#### Scenario: Position finer than the format
- **WHEN** a fix moved to 27.26 degrees north is written
- **THEN** the file holds 273N and a shift of 4.4 km is reported, to the nearest 0.1 km

### Requirement: Custom tracks can be written as best tracks
The system SHALL write a custom track in best-track format when the user supplies its basin, cyclone number and technique. It SHALL write missing values as blanks and SHALL NOT invent them.

#### Scenario: Identity not supplied
- **WHEN** the Beryl custom track is written as a best track with no basin or cyclone number
- **THEN** nothing is written and both missing items are named

#### Scenario: Only 34-knot radii available
- **WHEN** the Beryl custom track is written with its identity supplied
- **THEN** the file has 121 times and no 50- or 64-knot rows
