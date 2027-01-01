# Spec Delta

## Purpose

Reads and writes comma-separated tracks made by the user's own processing, so that an edited track returns with the same columns, the same units and the edits intact.

## ADDED Requirements

### Requirement: Columns are matched by full name
The system SHALL match columns to quantities by complete recognized name, ignoring case, and never by part of a name.

#### Scenario: Radius column before the wind column
- **WHEN** a file has the column `radius_of_maximum_winds_m` with 20000 before the column `wind_speed` with 30
- **THEN** the maximum wind is 30 m/s and the radius of maximum winds is 20000 m

#### Scenario: Required column not recognized
- **WHEN** a file has no recognized latitude column
- **THEN** the file is refused, and the message lists the columns found and the accepted names

### Requirement: Units come from column names
The system SHALL take a column's unit from its name ending: `_m`, `_km`, `_nm`, `_mps`, `_kt` or `_hpa`. The short names in the 2025 documentation SHALL keep their documented units of metres, metres per second and hectopascals.

#### Scenario: Wind in knots
- **WHEN** a file has the column `maximum_sustained_wind_kt` with 100
- **THEN** the maximum wind is 51.44 m/s to two decimals

#### Scenario: Documented short name
- **WHEN** a file has the column `r34_ne` with 74080
- **THEN** the northeast 34-knot radius is 74080 m

### Requirement: Conflicting columns are refused
When two columns describe one quantity with different values, the system SHALL refuse the file, name both columns and the first row that differs, and let the user choose which column to use.

#### Scenario: Edited file exported by the 2025 application
- **WHEN** a file has 74.59 in `maximum_sustained_wind_mps` and 50 in `wind_speed` in the same row
- **THEN** the file is refused and both columns are named
- **AND** choosing `wind_speed` loads 50 m/s as an edit of the original 74.59 m/s

#### Scenario: File written after a column was chosen
- **WHEN** that track is written and read again
- **THEN** both columns hold 50 in that row, and no choice is needed

### Requirement: Faulty 2025 exports are refused
The 2025 application wrote gusts in the radius of maximum winds column when it exported a best track or forecast. The system SHALL recognize such a file, refuse it, and tell the user to load the original best-track file.

#### Scenario: Best track exported by the 2025 application
- **WHEN** a file has the columns `storm_id`, `model`, `datetime` and `forecast_hour`, and values in `radius_of_maximum_winds_m`
- **THEN** the file is refused, and the message says that gusts were written as the radius of maximum winds

### Requirement: Every row has a valid time
The system SHALL read times in Coordinated Universal Time from either a date-time column or separate year, month, day, hour and minute columns. A file without times SHALL be refused.

#### Scenario: No time columns
- **WHEN** a file has positions but no time columns
- **THEN** the file is refused with a message that times are required

#### Scenario: Repeated time
- **WHEN** two rows have the same time
- **THEN** the file is refused and both lines are named

#### Scenario: Two time sources disagree
- **WHEN** a row's date-time column says 03:00 and its hour column says 6
- **THEN** the file is refused and the row is named

### Requirement: Custom files return with their own columns
Writing a track that came from a custom file SHALL use that file's columns, order and units. Unedited values SHALL keep their original text, and unrecognized columns SHALL be kept.

#### Scenario: Edited wind survives a round trip
- **WHEN** one Beryl wind is changed from 74.59 to 50 m/s, and the track is written and read again
- **THEN** that wind is 50 m/s, and the file has the same 18 columns as the original
- **AND** every other value has its original text

#### Scenario: File that counts longitude to 360
- **WHEN** a file gives longitudes near 280 and one fix is moved to -81 degrees
- **THEN** that row is written with a longitude of 279

### Requirement: Best tracks can be written as custom files
Writing a best track or forecast as a custom file SHALL give one row per time, with columns for the radii of each threshold present in the track. Missing values SHALL be blank.

#### Scenario: Milton as a custom file
- **WHEN** the Milton 2024 best track is written as a custom file
- **THEN** it has 28 rows, with 12 wind radius columns covering 34, 50 and 64 knots
- **AND** the central pressure is blank in the first 4 rows
