# Spec Delta

## Purpose

Calculates the wind and pressure that ADCIRC's symmetric vortex gives at any place and time, so that a track is judged by the formula that will drive the surge model.

## ADDED Requirements

### Requirement: The vortex is ADCIRC's
Wind and pressure SHALL agree with ADCIRC's source at commit 452678a, with its default settings, to within 0.001 m/s and 0.001 hPa.

#### Scenario: Values calculated from ADCIRC's source
- **WHEN** the 50 cases in `tests/reference/vortex.json` are calculated, for a storm in each hemisphere
- **THEN** every wind is within 0.001 m/s and every pressure within 0.001 hPa

#### Scenario: Inside the eye
- **WHEN** the vortex is calculated exactly at its center
- **THEN** the wind is 0 m/s and the pressure is the central pressure

### Requirement: Nothing is calculated beyond the track
The library SHALL give no value outside the time of the track, or where the track has no wind, pressure or radius of maximum winds.

#### Scenario: After the last fix
- **WHEN** the vortex is asked for one hour after the last fix
- **THEN** there is no value

#### Scenario: Storm crossing the date line
- **WHEN** a storm moves from 179.5 east to 179.5 west in 6 hours
- **THEN** halfway between, its center is at 180 degrees
