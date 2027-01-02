# Spec Delta

## ADDED Requirements

### Requirement: A track can be fitted through the generalized vortex
The user SHALL choose the vortex. With the generalized vortex the wind radii by quadrant at 34, 50 and 64 knots SHALL be fitted too. The radius of maximum winds SHALL be fitted only at fixes without wind radii, because ADCIRC reads it only there.

#### Scenario: Dorian through the generalized vortex
- **WHEN** Dorian is fitted to its five buoys with the generalized vortex
- **THEN** the errors at omitted buoys fall from 5.0 to 3.1 hPa and from 7.2 to 5.1 m/s, and the adjustment is supported
- **AND** wind radii are adjusted, and no radius of maximum winds is

#### Scenario: A quadrant that was made wrong
- **WHEN** every southeast wind radius of Helene is halved, and the track is fitted to winds calculated from the original
- **THEN** the southeast 34-knot radius at 2024-09-26 12:00 is nearer to the original than before, and no radius of zero becomes another value

### Requirement: The answer does not depend on the order of the work
The fit SHALL minimize one stated cost. It SHALL start both from the original track and from a fit in which every source has full weight, and SHALL keep the answer with the lower cost.

#### Scenario: Sources in another order
- **WHEN** the same observations are given in reverse order
- **THEN** no adjusted value differs by more than one part in a million
