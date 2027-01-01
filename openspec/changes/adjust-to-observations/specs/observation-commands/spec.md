# Spec Delta

## Purpose

Makes comparison and adjustment available from a terminal or a script.

## ADDED Requirements

### Requirement: Comparing from the command line
`compare` SHALL print the errors at each source and everything that was not used, and SHALL write nothing.

#### Scenario: Compare Helene with buoys and satellites
- **WHEN** `compare` is run on Helene with its buoys and satellite fixes
- **THEN** it lists 2 buoys and 7 satellite sources, and exits with 0

### Requirement: Adjusting from the command line
`adjust` SHALL write the track in the format it was read from, with a table of every change, its uncertainty and the test on omitted sources.

#### Scenario: Adjust Dorian and export it
- **WHEN** `adjust` is run on Dorian with its buoys, and `export` on the result
- **THEN** both succeed, and the adjusted file has the same times and columns as the original

### Requirement: Unsupported adjustments are not written
`adjust` SHALL exit with 1 and write no track when the test does not support it, unless the user insists.

#### Scenario: Helene is already as good as its observations
- **WHEN** `adjust` is run on Helene with its satellite fixes
- **THEN** it fails, writes no track, and names `--insist`
- **AND** with `--insist` the best-track file is written
