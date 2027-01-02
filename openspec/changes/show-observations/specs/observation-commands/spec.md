# Spec Delta

## ADDED Requirements

### Requirement: Assessing from the command line
`assess` SHALL print the judgment of every source with its error and the error expected, and the name of every doubtful reading in the form that `--discard` takes.

#### Scenario: Assess Helene
- **WHEN** `assess` is run on Helene with its buoys and satellite fixes
- **THEN** it lists 9 sources, and buoy 42036 is doubtful

#### Scenario: Name that does not exist
- **WHEN** `--discard 41999` is given and no such station exists
- **THEN** the command exits with 1 and says so

### Requirement: The viewer is written from the command line
`view` SHALL write the page with or without files, and SHALL refuse a file with a fault before it writes.

#### Scenario: Viewer without files
- **WHEN** `view --out page.html` is run
- **THEN** a page is written into which files can be opened

#### Scenario: Viewer with a faulty file
- **WHEN** `view` is given a station file without a position
- **THEN** it exits with 1 and writes nothing
