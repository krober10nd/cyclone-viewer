# Spec Delta

## Purpose

Compares a track with observations and fits it to them, with a statement of confidence and a test on observations that were left out.

## ADDED Requirements

### Requirement: Comparison comes without change
The library SHALL report how far the vortex is from each source, in pressure and wind, without changing the track.

#### Scenario: Official track of Hurricane Dorian against five buoys
- **WHEN** the Dorian track is compared with its buoys
- **THEN** the overall errors are 5.3 hPa and 6.2 m/s, to one decimal, and the track has no edits

### Requirement: One fit over the whole period
Position, maximum wind, central pressure and radius of maximum winds SHALL be fitted together, held to the original track by its expected errors and smooth in time.

#### Scenario: Same answer as independent code
- **WHEN** Dorian is fitted to all five buoys at any distance
- **THEN** every position is within 0.001 degrees, every wind and radius within 0.05 knots and nautical miles, and every pressure within 0.05 hPa of `tests/reference/adjustment.json`

#### Scenario: Observations that agree with the track
- **WHEN** a track is fitted to values calculated from itself
- **THEN** no wind changes by more than 0.1 m/s and no pressure by more than 0.1 hPa

#### Scenario: Track that was made wrong
- **WHEN** the central pressure of every fix of a track is raised by 10 hPa, and it is fitted to pressures calculated from the original at 4 stations
- **THEN** the error in central pressure is less than half at the fixes between the first and last reading

### Requirement: A faulty source counts for less
A source that disagrees more than expected SHALL be given less weight as a whole, and no source SHALL gain weight by agreeing well.

#### Scenario: One station reads 8 hPa too high
- **WHEN** one of four stations has 8 hPa added to every pressure
- **THEN** its squared misfit factor is at least 5 times that of every other station

### Requirement: Satellite winds constrain intensity and structure
Wind radii, maximum winds and radii of maximum winds SHALL enter the same fit as station readings. A strongest wind SHALL NOT be used when the storm's ring of strongest wind is smaller than the area that one value of the sensor covers. Passes within 3 hours of each other SHALL count as one source.

#### Scenario: Three radars within three minutes
- **WHEN** Helene is compared with its satellite passes
- **THEN** the three radar passes from 23:36 to 23:38 on 26 September 2024 are one source

#### Scenario: Coarse sensor over a small eye
- **WHEN** a radiometer that averages over 40 km gives a maximum wind for a storm with a radius of maximum winds of 20 nautical miles
- **THEN** its wind radii are used, and its maximum wind is listed as left out

#### Scenario: Track with wrong size and intensity
- **WHEN** the radius of maximum winds of Helene's track is raised by half and its maximum winds by a tenth, and it is fitted to the satellite passes
- **THEN** at 00:00 on 27 September 2024 both are nearer to the original than before

### Requirement: Every adjustment is tested on omitted sources
Each source SHALL be left out in turn and compared with a track fitted to the others. An adjustment SHALL be called supported only if neither pressure nor wind gets worse overall and at least one gets better.

#### Scenario: Supported for Hurricane Dorian
- **WHEN** Dorian is fitted to its buoys
- **THEN** the errors at omitted buoys fall from 5.3 to 2.4 hPa and from 6.2 to 4.7 m/s, and the adjustment is supported

#### Scenario: Not supported when the maximum wind is kept
- **WHEN** Dorian is fitted to its buoys with the maximum wind held
- **THEN** the adjustment is not supported

#### Scenario: A single source
- **WHEN** there is one source only
- **THEN** the adjustment is neither supported nor refuted

### Requirement: Adjustments are edits with an uncertainty
Each adjusted value SHALL be an edit of the kind `calculation`, with one standard deviation and the sources used. The original SHALL be kept. A value that the observations say almost nothing about SHALL be left as it was.

#### Scenario: Undo
- **WHEN** the edits of the kind `calculation` are removed
- **THEN** every value of the track is as it was

#### Scenario: Fix far from any observation
- **WHEN** the last fix of a track is two days after the one before it, with no observation between
- **THEN** its last fix is not changed

#### Scenario: Maximum wind is labeled
- **WHEN** a maximum wind is adjusted
- **THEN** the reason of the edit says that it suits the vortex and is not an estimate of intensity

### Requirement: Nothing is fitted to faults
A station pressure more than 20 hPa below the center of the storm SHALL be left out with its wind, as SHALL readings more than 300 km from the center.

#### Scenario: Buoy that sends zeros
- **WHEN** a buoy near the storm reports 903.5 hPa with no wind, as 42022 did in October 2026
- **THEN** both values are left out, with the reason
