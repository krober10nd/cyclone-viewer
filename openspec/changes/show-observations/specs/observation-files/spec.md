# Spec Delta

## ADDED Requirements

### Requirement: Airport weather reports are read
The library SHALL read aviation routine weather reports (METAR) in the table that the Iowa Environmental Mesonet gives, with sea level pressure in hPa and wind in knots. Their pressure SHALL be used. Their wind SHALL be shown but not fitted, because wind over land is weaker than the wind over the sea that the vortex gives.

#### Scenario: Airports in Hurricane Dorian
- **WHEN** `data/observations/dorian-2019-airports.csv` is read
- **THEN** it has 43 reports from 3 airports, and every one is marked as on land

#### Scenario: Wind at an airport
- **WHEN** Dorian is compared with those reports
- **THEN** each airport has pressures and no winds, and the reason is listed

#### Scenario: Report without a position
- **WHEN** the table was downloaded without latitude and longitude
- **THEN** it is refused, and the message names the missing columns

### Requirement: Observations can be discarded by name
The user SHALL be able to leave out a whole source or one reading. It SHALL then be listed as discarded by the user. Nothing SHALL be discarded without the user.

#### Scenario: Discard one reading
- **WHEN** `41004@2019-09-05T12:00` is discarded
- **THEN** station 41004 has one reading fewer, and the reading is listed as discarded by the user

#### Scenario: Discard a station
- **WHEN** `41004` is discarded
- **THEN** Dorian is compared with 4 buoys
