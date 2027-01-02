# Spec Delta

## ADDED Requirements

### Requirement: The vortex is chosen on the command line
`check`, `export`, `compare`, `assess`, `adjust` and `view` SHALL accept `--vortex symmetric` or `--vortex generalized`, and SHALL use the symmetric vortex if neither is given. An option that the chosen vortex does not have SHALL be refused.

#### Scenario: Export for the generalized vortex
- **WHEN** `export --vortex generalized` is run on Helene with `--preprocessor-input`
- **THEN** both files are written, and the printed settings are NWS 20 and its wind line

#### Scenario: Option of the other vortex
- **WHEN** `--boundary-layer` is given with the generalized vortex
- **THEN** it exits with 2 and says that ADCIRC fixes the factor at 0.9
