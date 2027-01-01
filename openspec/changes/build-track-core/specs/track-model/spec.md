# Spec Delta

## Purpose

Defines what a storm track holds, in which units, and how edits are recorded, so that every reader, writer, map and model export works from the same numbers.

## ADDED Requirements

### Requirement: One fix for each valid time
A track SHALL hold exactly one fix for each valid time. Each fix SHALL hold the radii of every wind threshold given for that time.

#### Scenario: Best track with three thresholds
- **WHEN** the Milton 2024 best track (62 rows) is read
- **THEN** the track has 28 fixes
- **AND** the fix at 2024-10-07 18:00 holds 34-, 50- and 64-knot radii

#### Scenario: Forecast file with many techniques
- **WHEN** the Otto 2004 forecast file (8712 rows) is read
- **THEN** it gives 765 tracks with positions, holding 8329 fixes in total

### Requirement: Missing values are distinct from zero
The system SHALL represent a value that was not given as missing. It SHALL keep a zero only where zero is a real measurement.

#### Scenario: Pressure given as zero
- **WHEN** the Milton 2024 fix at 2024-10-04 00:00 is read, whose pressure field is 0
- **THEN** its central pressure is missing

#### Scenario: Threshold reached in some quadrants only
- **WHEN** a fix has 64-knot radii of 0, 20, 20 and 0 nautical miles
- **THEN** the northeast and northwest radii are zero, and the southeast and southwest radii are 37040 m

#### Scenario: Quadrant left blank
- **WHEN** a 34-knot row has radii of 60, blank, 40 and 50 nautical miles
- **THEN** the southeast radius is missing, and the other three are kept

#### Scenario: Threshold with no radii
- **WHEN** all four radii of a threshold are 0 or blank
- **THEN** the fix holds no radii for that threshold

### Requirement: Stored units are fixed and explicit
The system SHALL store distances in metres, speeds in metres per second and pressures in hectopascals, using 1 nautical mile = 1852 m and 1 knot = 1852/3600 m/s.

#### Scenario: Milton near peak intensity
- **WHEN** the Milton 2024 fix at 2024-10-07 18:00 is read (150 knots, 909 hPa, radius of maximum winds 5 nautical miles)
- **THEN** it holds 77.17 m/s to two decimals, 909 hPa and 9260 m

### Requirement: Longitudes use one range
The system SHALL accept longitudes from -180 to 360 degrees and store them from -180 up to, but not including, 180. Values outside the accepted range SHALL be reported as errors.

#### Scenario: Longitude measured eastward to 360
- **WHEN** a custom track gives a longitude of 280 degrees
- **THEN** the fix is kept with a longitude of -80 degrees

### Requirement: Winds state their averaging period
Each track SHALL record the averaging period of its maximum wind, or that it is unknown. The system SHALL NOT convert between averaging periods without being asked.

#### Scenario: Best track from a United States agency
- **WHEN** the Milton 2024 best track is read
- **THEN** its winds are recorded as 1-minute averages

#### Scenario: Custom track with no stated period
- **WHEN** the Beryl custom track is read
- **THEN** its averaging period is recorded as unknown

### Requirement: Edits keep the original
The system SHALL keep the original value of every edited quantity, list all edits in a track, and restore any of them.

#### Scenario: Revert one edit
- **WHEN** the wind of one fix is changed from 74.6 to 50 m/s and then reverted
- **THEN** the fix holds its original value and the track lists no edits

### Requirement: An edit changes only what was edited
Editing one quantity SHALL leave every other quantity in the track unchanged.

#### Scenario: Wind edited, pressure kept
- **WHEN** the wind of a fix with a central pressure of 935 hPa is changed to 50 m/s
- **THEN** its central pressure is still 935 hPa

### Requirement: Edits state their origin
Each edit SHALL record whether it was made by hand, by a custom-file column choice or by a calculation, with a short reason. An edit made by a calculation SHALL also be able to hold the uncertainty of the new value.

#### Scenario: Manual and calculated edits together
- **WHEN** a fix has a wind edited by hand and a radius of maximum winds set by a calculation with an uncertainty of 3 km
- **THEN** the list of edits shows both origins, and the uncertainty of 3 km for the second
- **AND** all calculated edits can be reverted together, leaving the manual edit in place
