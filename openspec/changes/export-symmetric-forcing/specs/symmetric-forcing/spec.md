# Spec Delta

## Purpose

Writes the track file that the symmetric vortex of the Advanced Circulation model (ADCIRC, option NWS 8) reads, and refuses tracks that it would stop on or silently misuse.

## ADDED Requirements

### Requirement: The file covers the run
The export SHALL contain the fixes inside the run period, the last one before it and the first one after it. Where a fix falls exactly on the start or end, the one beyond it is not needed, and SHALL be included only if it is fit to use. The export SHALL refuse a track that starts after the run or ends before it, because ADCIRC stops on both.

#### Scenario: Milton from 5 to 10 October
- **WHEN** the Milton 2024 best track is exported for 2024-10-05 06:00 to 2024-10-10 12:00
- **THEN** the file runs from 2024-10-05 00:00 to 2024-10-10 18:00

#### Scenario: Start exactly on the first usable fix
- **WHEN** Milton is exported for 2024-10-05 00:00 to 2024-10-10 12:00, and the fix before it has no central pressure
- **THEN** the file starts at 2024-10-05 00:00

#### Scenario: Run longer than the track
- **WHEN** Milton is exported for a run that ends on 2024-10-20 00:00
- **THEN** nothing is written, and the message gives the time at which the track ends

#### Scenario: No period given
- **WHEN** a track is exported with no run period
- **THEN** the run is taken from its first to its last fix, and a notice says that the track ends exactly when the run does

### Requirement: Unfit tracks are refused
The export SHALL refuse a track with any error for the symmetric vortex among the fixes it would write. The refusal SHALL list the errors and the longest period that could be exported. An error in wind radii alone SHALL NOT refuse the track, because this vortex does not read them, and SHALL be a notice.

#### Scenario: Milton from its first fix
- **WHEN** the whole Milton 2024 best track is exported, whose first 4 fixes have no central pressure
- **THEN** nothing is written, and the message says that 2024-10-05 00:00 to the last fix could be exported

#### Scenario: Wind radii out of order
- **WHEN** a track whose only error is a 50-knot radius beyond the 34-knot radius is exported
- **THEN** the file is written, and a notice names the error

#### Scenario: Value lost in rounding
- **WHEN** a fix has a radius of maximum winds of 500 m, which rounds to 0 nautical miles
- **THEN** nothing is written, and the fix is named

### Requirement: Best-track rows are kept as they are
For a best track, every row of a written fix SHALL be the row that was read, apart from edited fields.

#### Scenario: Same file as OceanMeshStudio
- **WHEN** the unedited Milton 2024 best track is exported for 2024-10-05 06:00 to 2024-10-10 12:00
- **THEN** the file matches the one OceanMeshStudio writes, apart from spaces at the ends of lines

### Requirement: Any track is written as best-track rows
ADCIRC accepts only the techniques BEST, OFCL and CALM. The export SHALL write each fix of a forecast or custom track as a BEST row at its own valid time. It SHALL NOT require a basin or cyclone number, which ADCIRC does not read, and SHALL write XX and 00 when they are unknown.

#### Scenario: Beryl without an identity
- **WHEN** the Beryl custom track is exported for 2024-07-01 00:00 to 2024-07-08 12:00 with no basin or number
- **THEN** every row has the technique BEST, the basin XX and the number 00
- **AND** ADCIRC's column positions give the track's positions, winds and pressures, rounded to the format

#### Scenario: Forecast
- **WHEN** a complete forecast that started at 2024-10-07 00:00 is exported
- **THEN** its 12-hour fix is a BEST row dated 2024100712 with a forecast hour of 0

### Requirement: Fixes between hours are left out and reported
ADCIRC reads the hour but not the minute. The export SHALL leave out fixes that are not on a whole hour and SHALL name each one.

#### Scenario: Landfall fix at half past the hour
- **WHEN** a track has fixes at 00:00, 00:30 and 06:00
- **THEN** the file has the fixes at 00:00 and 06:00, and a notice names the one at 00:30

### Requirement: Runs across New Year are refused
ADCIRC counts a BEST row's time from the start of that row's year. The export SHALL refuse a file whose fixes or run start fall in different years.

#### Scenario: Storm at the end of December
- **WHEN** a track from 2024-12-30 to 2025-01-03 is exported for that period
- **THEN** nothing is written, and the message explains that ADCIRC would place the January fixes before the December ones

### Requirement: Run settings are given with the file
The export SHALL give the `fort.15` wind line, holding the run start, a storm number and the boundary layer factor, and the run length in days. The run start SHALL be on a whole hour.

#### Scenario: Wind line for Milton
- **WHEN** Milton is exported for 2024-10-05 00:00 to 2024-10-10 12:00 with the usual factor of 0.9
- **THEN** the wind line is `2024 10 05 00 1 0.9` and the run length is 5.5 days

### Requirement: The wind averaging period is passed on
ADCIRC takes winds as 1-minute averages unless told otherwise, and accepts only 1 or 10 minutes. The export SHALL give the setting for 10-minute winds, warn when the period is unknown, and refuse any other period.

#### Scenario: Ten-minute winds
- **WHEN** a track with 10-minute winds is exported
- **THEN** the run settings include `&nws08Control windspeed_averaging_minute=10 /`

#### Scenario: Unknown period
- **WHEN** the Beryl custom track is exported without stating its averaging period
- **THEN** the file is written, and a notice says that ADCIRC will take the winds as 1-minute averages

### Requirement: The finished file is read back
The export SHALL read its own output by ADCIRC's character positions and SHALL fail if any time, position, wind, pressure or radius of maximum winds differs from what was meant.

#### Scenario: Row that is out of position
- **WHEN** a best-track file has a row in which the fields are not at ADCIRC's positions
- **THEN** nothing is written, and the line is named

### Requirement: What the vortex ignores is stated
The export SHALL say that the symmetric vortex does not use wind radii, outer pressure or outer radius when the track has edits to them.

#### Scenario: Edited wind radius
- **WHEN** a track with an edited 34-knot radius is exported
- **THEN** a notice says that the edit has no effect on the symmetric vortex
