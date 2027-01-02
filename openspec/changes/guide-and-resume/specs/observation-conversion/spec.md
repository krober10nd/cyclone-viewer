# Spec Delta

## Purpose

Brings a wind measured at a station to what the vortices give, a 10-minute mean at 10 m over the sea, in steps that can be shown.

## ADDED Requirements

### Requirement: Height
A wind at sea SHALL be brought to 10 m with the logarithmic law over the open sea. Without a height it SHALL be shown, and not fitted.

#### Scenario: Buoy with its anemometer at 5 m
- **WHEN** a buoy measured 20 m/s at 5 m
- **THEN** the factor for height is 1.08, and the wind at 10 m is 21.6 m/s

#### Scenario: Airport
- **WHEN** the wind was measured at an airport
- **THEN** it has no factor, and the reason why it is not fitted names the land

### Requirement: Averaging period
A mean at a fixed time SHALL NOT be scaled for its averaging period. The highest average within 10 minutes SHALL be scaled to the 10-minute mean with the factors at sea of the World Meteorological Organization's guidance.

#### Scenario: Mean over 8 minutes
- **WHEN** a file gives 8 for `wind_averaging_minutes`
- **THEN** the factor is 1

#### Scenario: Highest minute within ten
- **WHEN** it also gives 10 for `wind_highest_within_minutes`, with an averaging period of 1 minute
- **THEN** the wind is divided by 1.05
