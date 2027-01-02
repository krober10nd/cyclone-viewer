# Spec Delta

## Purpose

Gives a first judgment of every observation before it is used, so that a user sees quickly where to look.

## ADDED Requirements

### Requirement: Each observation is judged against what errors explain
The library SHALL compare each difference from the original track with the expected error of the observation and of the track together. Below 2 standard deviations it SHALL call the value good, from 2 it needs a look, and from 3.5 it is doubtful. It SHALL give the reason in words.

#### Scenario: Observations that the track explains
- **WHEN** Dorian's five buoys are assessed
- **THEN** none is doubtful, and each has its error in hPa and m/s and the error that was expected

#### Scenario: Station with a wrong calibration
- **WHEN** 40 hPa are added to every pressure of one buoy
- **THEN** that buoy is doubtful, the reason says that its pressure is higher than the track's, and no other buoy is doubtful

### Requirement: A reading that stands alone is found
A station value that differs from both its neighbors in time by more than 5 of its own expected errors in the same direction SHALL be doubtful.

#### Scenario: One jump in a record
- **WHEN** one pressure of a buoy is raised by 12 hPa
- **THEN** that reading is doubtful because it stands alone, and its station is not doubtful as a whole

### Requirement: The judgment changes nothing
The assessment SHALL NOT discard anything, because a good observation looks doubtful where the track is wrong.

#### Scenario: Assessment before a comparison
- **WHEN** observations are assessed and then compared
- **THEN** the comparison is the same as without the assessment
