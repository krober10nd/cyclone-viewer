# Spec Delta

## ADDED Requirements

### Requirement: The track can be fitted to one quantity
The fit SHALL use pressure and wind, or pressure alone, or wind alone, as the user chooses. With pressure alone, wind SHALL follow from the vortex, or stay as it was if the user says so. With wind alone, central pressure SHALL stay as it was. Errors of the quantity that is not used SHALL be reported as an independent check.

#### Scenario: Pressure alone
- **WHEN** Dorian is fitted to pressure alone
- **THEN** the result is the same if every measured wind is changed
- **AND** the error at measured winds falls below that of the original track

#### Scenario: Wind alone
- **WHEN** Dorian is fitted to wind alone
- **THEN** the result is the same if every measured pressure is changed, and no central pressure changes

#### Scenario: Pressure alone with the maximum wind kept
- **WHEN** Dorian is fitted to pressure alone and the maximum wind is kept
- **THEN** the check does not support it, and says that pressure improved and wind got worse
