# Spec Delta

## Purpose

Writes the `fort.22` file with which ADCIRC runs its Generalized Asymmetric Holland Model (meteorological option 20), without the separate preprocessor.

## ADDED Requirements

### Requirement: The file is finished
The library SHALL write the rows that `aswip` would write, with hours counted from the start of the run, and SHALL state the settings that belong in `fort.15`. It SHALL read its own text back and refuse to return a file that gives other winds.

#### Scenario: Helene for the generalized vortex
- **WHEN** `data/observations/helene-2024-track.dat` is exported
- **THEN** the file holds 13 times from 2024-09-24 12:00 to 2024-09-27 12:00, the wind line is `2024 09 24 12 1 0.9 1`, and the run is 3 days long

#### Scenario: Input for the preprocessor
- **WHEN** the same track is exported
- **THEN** the input for `aswip` is given too, and its times, positions, winds, pressures and wind radii are those of the finished rows

### Requirement: What ADCIRC would misread is refused
The library SHALL refuse winds that are not 1-minute averages, a run that does not start at a fix, a run of more than 999 hours, a track across the date line, and a fix to which no vortex can be fitted.

#### Scenario: Run that starts between fixes
- **WHEN** Helene is exported from 2024-09-24 15:00
- **THEN** it is refused, and the message names the fixes before and after

#### Scenario: Winds averaged over 10 minutes
- **WHEN** a track states that its winds are 10-minute averages
- **THEN** it is refused

### Requirement: What ADCIRC fills in is said
The library SHALL give a notice where a fix has no wind radii or lacks some quadrants, where the pressure profile is unusually sharp, where an edit has no effect, and where the storm is south of the equator.

#### Scenario: Fix without wind radii
- **WHEN** every wind radius of one fix is removed
- **THEN** a notice says that ADCIRC uses the radius of maximum winds there

#### Scenario: Storm south of the equator
- **WHEN** a track has negative latitudes
- **THEN** a notice says that ADCIRC's preprocessor assumes counterclockwise winds
