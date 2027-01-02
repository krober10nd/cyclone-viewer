# Spec Delta

## Purpose

Places wind radii on the earth and reads them back from map positions, so that what is drawn or dragged in a quadrant is the value stored for that quadrant.

## ADDED Requirements

### Requirement: Quadrants follow compass bearings
The system SHALL place the northeast quadrant between bearings 0 and 90 degrees, southeast between 90 and 180, southwest between 180 and 270, and northwest between 270 and 360, clockwise from north.

#### Scenario: Milton before landfall
- **WHEN** the 34-knot outline is computed for Milton at 2024-10-09 18:00, centred at 26.3 north 83.9 west, with radii of 180, 170, 110 and 220 nautical miles
- **THEN** the middle of each arc is within 0.001 degrees of these positions: northeast 28.3996 north 81.4905 west, southeast 24.2813 north 81.7039 west, southwest 24.9975 north 85.3293 west, northwest 28.8604 north 86.8577 west

### Requirement: Radii are distances over the earth
Every point on an arc SHALL lie at the stored radius from the centre, within 10 m, measured along a great circle on a sphere of radius 6371.0088 km.

#### Scenario: Large radius at high latitude
- **WHEN** an arc with a radius of 270 nautical miles is computed at 45 degrees north
- **THEN** every point on it is 500.04 km from the centre, within 10 m

### Requirement: Zero and missing quadrants are drawn differently
A quadrant with a radius of zero SHALL draw the outline through the storm centre. A quadrant with a missing radius SHALL be reported as missing and SHALL NOT be drawn as zero.

#### Scenario: Two quadrants at zero
- **WHEN** the 64-knot outline is computed for radii of 0, 20, 20 and 0 nautical miles
- **THEN** it covers only the southeast and southwest quadrants and passes through the centre

### Requirement: A dragged handle sets only its own quadrant
Moving a quadrant's handle SHALL set that quadrant's radius to the distance from the storm centre to the handle, and SHALL leave the other quadrants unchanged, even if the handle leaves its quadrant.

#### Scenario: Southeast handle moved
- **WHEN** Milton's southeast 34-knot handle at 2024-10-09 18:00 is moved to a point 200 nautical miles from the centre
- **THEN** the southeast radius is 200 nautical miles
- **AND** the northeast, southwest and northwest radii are still 180, 110 and 220 nautical miles

### Requirement: Geometry is continuous across the date line
Outlines and tracks that cross 180 degrees longitude SHALL be given as continuous coordinates, with no jump of more than 180 degrees between neighboring points.

#### Scenario: Storm beside the date line
- **WHEN** a 200 nautical mile outline is computed for a centre at 15 north 179.5 east
- **THEN** no two neighboring points differ by more than 180 degrees of longitude
