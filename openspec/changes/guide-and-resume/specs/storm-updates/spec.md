# Spec Delta

## Purpose

Tells whether observations that arrive after a fit change the storm in a way that matters, and keeps the tool to storms that have happened.

## ADDED Requirements

### Requirement: New observations are found
Files of observations SHALL add to each other. Where two hold the same station and time, the later file SHALL count. The program SHALL list what is new, changed or gone since the last fit.

#### Scenario: Second file of a buoy
- **WHEN** a second file repeats one reading with another pressure and adds two
- **THEN** there are two new readings and one changed, each under its station

### Requirement: A change is judged by the earlier uncertainty
A change of the storm SHALL count as meaningful if a fitted value moved by more than its uncertainty in the earlier fit.

#### Scenario: Buoy that changes the storm
- **WHEN** Dorian is fitted without buoys 41025 and 41064, and then with them
- **THEN** the change is meaningful, and the largest is listed first

#### Scenario: Reading that changes nothing
- **WHEN** one reading is left out of the earlier fit, far from the closest approach
- **THEN** the change is not meaningful

### Requirement: The storm ends now
Fixes after the current time SHALL be left out before a track is used, and the user SHALL be told how many.

#### Scenario: Track that runs ahead
- **WHEN** a best track or a custom file is cut in its middle
- **THEN** the fixes up to that moment stay with their own rows, and writing the track gives those rows back
