# Spec Delta

## ADDED Requirements

### Requirement: The conversion of a wind is visible
When a station is selected, the viewer SHALL show for the time on the clock: the wind as measured, the factor for height, the factor for averaging with its reason, and the wind that is compared, next to that of the vortex before and after.

#### Scenario: Steps of a conversion
- **WHEN** buoy 41025 is selected in Dorian at 2019-09-06 12:00
- **THEN** the steps show 57 kt, × 1.08 for 5 m to 10 m, × 1.00 for an 8-minute mean, and 61 kt

### Requirement: The first opening explains the tool
On the first opening a dialog SHALL say what the tool does and that it makes no forecast. It SHALL offer a demonstration, and SHALL be closable. It SHALL NOT open by itself again unless there is work to continue.

#### Scenario: First opening
- **WHEN** the page is opened for the first time
- **THEN** the dialog is open and names the hindcast, and after closing and loading again it stays closed

### Requirement: A demonstration
The demonstration SHALL lead through the steps of the work with a storm that is in the page, and SHALL give back the user's own storm at its end.

#### Scenario: Guided demonstration
- **WHEN** the demonstration is run to its end while Helene is open
- **THEN** each card points at something that is on the screen, and Helene is back afterwards with its choices

### Requirement: Work can be saved and resumed
The viewer SHALL save files, choices and the last fit as one file, and SHALL go on from it. It SHALL also keep the last work in the browser where that is allowed.

#### Scenario: Save and resume
- **WHEN** a project with a fit and a discarded buoy is opened in a new page
- **THEN** the same adjusted values are there without a new fit

#### Scenario: Observations that arrive later
- **WHEN** a project fitted without some buoys is opened, and then a file with them
- **THEN** the viewer names what is new, and after the next fit says whether the storm changed

### Requirement: The viewer is for storms that have happened
The viewer SHALL show the word "Hindcast" beside the time, and SHALL leave out fixes after the current time.

#### Scenario: Nothing ahead of now
- **WHEN** a track with a fix in the future is opened
- **THEN** that fix is not in the storm, and a message says so
