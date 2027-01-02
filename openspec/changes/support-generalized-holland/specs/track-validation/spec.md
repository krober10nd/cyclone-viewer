# Spec Delta

## MODIFIED Requirements

### Requirement: Values a vortex needs are checked
A missing maximum wind or central pressure SHALL be an error for both vortices. A missing radius of maximum winds SHALL be an error for the symmetric vortex, and for the generalized vortex only at a fix without wind radii. A missing outer pressure SHALL be no error, because ADCIRC reads it for neither vortex.

#### Scenario: Milton before its pressure was recorded
- **WHEN** the Milton 2024 best track is checked for either vortex
- **THEN** there are exactly 4 errors, all for missing central pressure, from 2024-10-04 00:00 to 18:00

#### Scenario: No outer pressure
- **WHEN** a track that is otherwise complete has no outer pressure
- **THEN** it is fit for both vortices

### Requirement: Pressure deficit is checked
A central pressure equal to or above the vortex's background pressure SHALL be an error. The background is 1013 hPa for both vortices, as fixed in ADCIRC.

#### Scenario: Beryl as a weak disturbance
- **WHEN** the Beryl custom track is checked for either vortex
- **THEN** 8 fixes have this error, the first at 2024-06-26 00:00 with 1013 hPa for both pressures

## ADDED Requirements

### Requirement: The outermost radius is needed
For the generalized vortex, a quadrant with a 50-knot or 64-knot radius and a missing 34-knot radius SHALL be an error, because nothing then describes the outer wind.

#### Scenario: Only a 64-knot radius
- **WHEN** the 34-knot and 50-knot radii of a fix are removed and a 64-knot radius is kept
- **THEN** the fix has an error for the generalized vortex and none for the symmetric vortex

#### Scenario: Radii instead of a radius of maximum winds
- **WHEN** a fix with wind radii has no radius of maximum winds
- **THEN** it is fit for the generalized vortex and unfit for the symmetric vortex
