# Spec Delta

## Purpose

Lets a user inspect, check, convert and export tracks from a terminal or a script, without the map editor.

## ADDED Requirements

### Requirement: File type is recognized
Every command SHALL accept best-track files, forecast files and custom tracks, and SHALL tell them apart by content, not by file name.

#### Scenario: Inspect each kind of file
- **WHEN** `inspect` is run on the Milton, Otto and Beryl files
- **THEN** it reports a best track of 28 fixes, 765 tracks and 323 rows without a position, and a custom track of 121 fixes

### Requirement: One track is chosen explicitly
A command that works on one track SHALL refuse a file with several until the technique, and if needed the start time, select one.

#### Scenario: Forecast file without a choice
- **WHEN** `check` is run on the Otto file with no technique
- **THEN** it fails, and lists techniques to choose from

### Requirement: Results can be used in scripts
A command SHALL exit with 0 when it succeeds, 1 when a track is unfit or refused, and 2 when it is called wrongly. Errors SHALL go to standard error.

#### Scenario: Check a track with errors
- **WHEN** `check` is run on the Milton file
- **THEN** it lists 4 errors and exits with 1

#### Scenario: Unknown option
- **WHEN** a command is given an option that does not exist
- **THEN** it exits with 2 and shows how to use the command

### Requirement: Files are not overwritten by accident
A command that writes SHALL refuse to replace an existing file unless told to, and SHALL write nothing when it fails.

#### Scenario: Output exists
- **WHEN** `export` is given an output path that exists
- **THEN** it fails and the file is unchanged
- **AND** with `--overwrite` the file is replaced

### Requirement: Conversion works in both directions
`convert` SHALL write any track as a custom file, and any track with a known identity as a best track, and SHALL report each rounding.

#### Scenario: Beryl to a best track and back
- **WHEN** Beryl is converted to a best track with the basin AL and number 2, and the result to a custom file
- **THEN** the final file has 121 rows and the same times

### Requirement: Conflicting columns can be settled
For a custom file in which two columns disagree, every command SHALL name the option that chooses a column.

#### Scenario: Edited file exported by the 2025 application
- **WHEN** `check` is run on a file with differing `maximum_sustained_wind_mps` and `wind_speed`
- **THEN** it fails and suggests `--use-column`
- **AND** with `--use-column wind_speed` the file is read
