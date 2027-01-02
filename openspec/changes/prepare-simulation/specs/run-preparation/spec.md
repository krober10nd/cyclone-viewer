# Spec Delta

## Purpose

Makes the track file and the control file of an ADCIRC run, with dates that fit the storm, the mesh and the ramps of the forcing.

## ADDED Requirements

### Requirement: The mesh is read
The program SHALL read a mesh in ADCIRC's format (fort.14) with its boundaries, and SHALL refuse one whose coordinates are not longitude and latitude.

#### Scenario: Example mesh
- **WHEN** `data/example-mesh/fort.14` is read
- **THEN** it has 513 nodes, 936 elements, one open boundary of 61 nodes and one land boundary

#### Scenario: Mesh in metres
- **WHEN** a node is at x 400000 and y 4100000
- **THEN** the mesh is refused, and the message says that degrees are needed

### Requirement: The track is clipped to the mesh
The track SHALL be kept for the time when the storm's center is in the mesh or within a buffer of it, 300 km if none is given, and no longer. It SHALL start at a fix. A circle SHALL be accepted instead of the mesh.

#### Scenario: Milton crosses a mesh of western Florida
- **WHEN** Milton 2024 is prepared for a mesh from 26 to 29 N and 84 to 82 W
- **THEN** the storm starts at the last fix before its center comes within 300 km, or one before that if gales need the time to ramp up, and the run ends when it leaves that distance
- **AND** fort.22 holds no fix more than one before the start or after the end

#### Scenario: Wider buffer
- **WHEN** the buffer is 600 km instead of 300 km
- **THEN** the storm starts earlier, and the run ends later or at the end of the track

#### Scenario: Storm elsewhere
- **WHEN** Milton is prepared for the example mesh of North Carolina
- **THEN** it is refused, and the message gives the distance

### Requirement: The ramps have time
Tides SHALL ramp up from the start of the run and settle before the storm. Wind and pressure SHALL ramp up from the start of the storm. If 34 knots reach the water of the mesh before the wind has ramped up, the storm SHALL start earlier, or there SHALL be a notice if the track does not allow it.

#### Scenario: Dorian on the example mesh
- **WHEN** Dorian is prepared with a fort.15 that ramps its tides over 8 days
- **THEN** the run starts on 2019-08-23 00:00, 13 days before the storm, and ends on 2019-09-06 23:00
- **AND** DRAMP is `8 8 0 8 8 8 0.5 0 13` with NRAMP 8

#### Scenario: Track that starts in a gale
- **WHEN** the first fix already brings 34 knots to the mesh
- **THEN** a notice says that the wind ramps up too late

#### Scenario: No tides
- **WHEN** fort.15 has no tides, rivers or water levels from a file
- **THEN** the run starts with the storm

### Requirement: Only what depends on the run is changed in fort.15
The program SHALL change the wind option and its line, run length, ramps, output times, nodal factors and arguments, and the date of netCDF files. Every other line SHALL stay as it was. It SHALL list each change. It SHALL never write over the user's own file.

#### Scenario: Lines that stay
- **WHEN** the example fort.15 is changed for Dorian
- **THEN** every line that is not in the list of changes is the same, and reading the new file gives the new values

#### Scenario: Control file with wind already
- **WHEN** fort.15 has option 308, with waves every 600 s
- **THEN** the generalized vortex gives option 320, and its line ends with 600

#### Scenario: Control file for another mesh
- **WHEN** fort.15 has tides for a different number of boundary nodes
- **THEN** it is refused, and the message names the line and asks whether the mesh belongs to it

#### Scenario: Nodal factors
- **WHEN** factors and arguments are calculated for four periods between 1997 and 2024
- **THEN** those of the eight main constituents are within 0.02 and 1 degree of OceanMeshStudio's

#### Scenario: Constituent that is not known
- **WHEN** fort.15 has a constituent named XYZ
- **THEN** its line is left as it was, and a notice names it

### Requirement: ADCIRC gets calm air and then the storm
fort.22 SHALL cover the whole run, with calm air until the storm starts, in a form that ADCIRC's own code reads to the same winds as this program shows.

#### Scenario: Files read by ADCIRC's code
- **WHEN** the text of `NWS20GET` reads the files made for Dorian
- **THEN** wind is zero and pressure 1013 hPa from the second hour until the storm starts, and afterwards both agree with this program to 0.001 m/s and 0.001 hPa

#### Scenario: Calm rows for the symmetric vortex
- **WHEN** Dorian is prepared with the symmetric vortex
- **THEN** there are two `CALM` rows, at the start of the run and 6 hours before the storm, and the second lies on the track behind the first fix

### Requirement: The spin-up can be a run of its own
The program SHALL offer a spin-up that writes a hot start file and a storm run that reads it.

#### Scenario: Two runs
- **WHEN** Dorian is prepared for two runs with a time step of 10 s
- **THEN** the first runs 13 days and writes its hot start file at step 112320, and the second has IHOT 567 and the full length
- **AND** the hours in the second fort.22 of the generalized vortex start from 0 at the storm

### Requirement: Preparing from the command line
`prepare` SHALL write the files to a folder, print the dates with the reason for each, the changes and the notices, and write nothing if anything is refused.

#### Scenario: Prepare Dorian
- **WHEN** `prepare` is run on Dorian with the example mesh and fort.15
- **THEN** it writes both files and exits with 0, and a second time it exits with 1 because they exist
