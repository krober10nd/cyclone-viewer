# Spec Delta

## Purpose

Reads wind and pressure from stations and satellites, and keeps faulty or unsuitable values out of a fit without hiding that it did so.

## ADDED Requirements

### Requirement: Station readings are read from a table
The library SHALL read a comma-separated table with a station, position, time in Coordinated Universal Time, and sea-level pressure, wind or both, in the units that its column names state. It SHALL refuse a file that it would have to guess about.

#### Scenario: Buoys in Hurricane Dorian
- **WHEN** `data/observations/dorian-2019-buoys.csv` is read
- **THEN** it has 194 readings at 5 stations, and the lowest pressure at station 41004 is 959.2 hPa

#### Scenario: Wind without a direction column
- **WHEN** a file has `wind_speed_mps` and no `wind_from_direction_deg`
- **THEN** it is refused, and the message names the missing column

#### Scenario: One station twice at one time
- **WHEN** two rows have the same station and time
- **THEN** the file is refused, and the message gives both line numbers

### Requirement: Faulty values are left out and listed
The library SHALL leave out single values that cannot be right, SHALL list each with its line and reason, and SHALL keep the other values of the same row.

#### Scenario: Codes for missing values
- **WHEN** a row has a pressure of 9999 hPa and a wind of 99 m/s from 999 degrees
- **THEN** both are left out and listed

#### Scenario: Record that stopped
- **WHEN** a station repeats its wind speed, direction and gust exactly, as 41037 does at 05:08 on 6 September 2019
- **THEN** the second wind is left out, and its pressure of 961.1 hPa is kept

### Requirement: Winds are brought to 10 metres
Station wind SHALL be brought from the height of the instrument to 10 m over the open sea. A wind whose height is not known SHALL NOT be used.

#### Scenario: Instrument on an oil platform
- **WHEN** a wind of 51 m/s is measured at 122 m, as at station 42361 in Hurricane Ike
- **THEN** it counts as 40.1 m/s at 10 m

#### Scenario: Height not given
- **WHEN** a file gives no height, and the user gives none
- **THEN** pressures are used, and every wind is listed as left out

### Requirement: Satellite winds are read as storm fixes
The library SHALL read satellite passes from the fix format of the Automated Tropical Cyclone Forecasting system: wind radii by quadrant and, for sensors that resolve them, the maximum wind and its radius. A radius of zero SHALL be treated as not given.

#### Scenario: Radar pass over Hurricane Helene
- **WHEN** the RADARSAT-2 rows of 23:38 on 26 September 2024 in `data/observations/helene-2024-fixes.dat` are read
- **THEN** the pass has a maximum wind of 115 knots, a radius of maximum winds of 18 nautical miles, and four 64-knot radii of 61, 77, 54 and 34 nautical miles
- **AND** its southeast 50-knot radius, which is zero, is not given

#### Scenario: Radiometer row from the product description
- **WHEN** the example row in the Soil Moisture and Ocean Salinity product description is read
- **THEN** it gives one 34-knot radius of 113 nautical miles in the northwest, for 10-minute winds

### Requirement: Only measurements of surface wind are used
Fixes that estimate a storm from cloud patterns or temperature, and fixes from aircraft or land radar, SHALL NOT be used as satellite winds. Radii cut off by land or the edge of a pass, and radii marked as poor, SHALL NOT be used.

#### Scenario: Temperature sounder
- **WHEN** `data/observations/helene-2024-fixes.dat` is read
- **THEN** its 37 rows of the type AMSU are listed as left out

#### Scenario: Radius cut off by the coast
- **WHEN** the scatterometer row of 15:35 on 25 September 2024 is read
- **THEN** only its northeast radius of 240 nautical miles is used

#### Scenario: Scatterometer in strong wind
- **WHEN** a scatterometer row gives a 50-knot radius
- **THEN** it is left out, because these sensors read low in strong wind
