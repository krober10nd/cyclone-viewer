# Spec Delta

## Purpose

Calculates the wind and pressure of ADCIRC's Generalized Asymmetric Holland Model at any place and time, so that a track can be compared with observations and fitted to them through the same formula that drives the surge model.

## ADDED Requirements

### Requirement: The solution per quadrant is that of ADCIRC
For every fix, threshold and quadrant the library SHALL find the radius of maximum winds, the exponent of the pressure profile and the vortex wind that ADCIRC's preprocessor `aswip` finds from the same row.

#### Scenario: Same file as the preprocessor
- **WHEN** the rows of Helene 2024, Milton 2024, Beryl 2024 and a made-up southern storm in `tests/reference/generalized.json` are solved
- **THEN** 110 of 111 finished rows equal those calculated from the text of ADCIRC's source, and the last differs by less than 0.1 nautical miles and 0.002 knots

### Requirement: Wind and pressure are those of ADCIRC
The library SHALL give the 10-minute wind at 10 m, in m/s toward east and north, and the pressure, in hPa, that ADCIRC calculates with its meteorological option 20.

#### Scenario: Same wind and pressure as the model
- **WHEN** both are calculated at more than 5000 places and times around those four storms
- **THEN** no wind differs by 0.001 m/s or more, and no pressure by 0.001 hPa or more

### Requirement: A smooth form exists for fitting
ADCIRC's search for the radius of maximum winds moves in steps, which would hide the effect of a small change of the track. The library SHALL offer the same vortex without steps, and SHALL use it only inside a fit.

#### Scenario: Without steps, for a fit
- **WHEN** the smooth form is compared with ADCIRC's values around those four storms
- **THEN** no wind differs by more than 0.7 m/s, and no pressure by more than 0.6 hPa
