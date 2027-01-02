# Tasks

## 1. Forcing library

- [x] 1.1 Select fixes from a track with their edits and rows, and verify that edits follow their fixes
- [x] 1.2 Write a reader by ADCIRC's character positions, and verify it against the three best-track files
- [x] 1.3 Implement run coverage, whole-hour, New Year and fitness rules, and verify each scenario in `symmetric-forcing`
- [x] 1.4 Write best tracks from their rows and other tracks as BEST rows, and verify Milton against OceanMeshStudio's file
- [x] 1.5 Give the wind line, run length, averaging setting and notices, and verify their scenarios

## 2. Command line

- [x] 2.1 Implement file recognition and track choice, and verify with the reference files
- [x] 2.2 Implement `inspect`, `check`, `convert` and `export`, and verify output, exit codes and overwriting
- [x] 2.3 Document each command in the README, and verify every example runs

## 3. Independent checks

- [x] 3.1 Write a Python script that follows ADCIRC's reading and timing statements over a whole run, and verify exported Milton and Beryl files with it
- [x] 3.2 Put likely faults into the code one at a time, and verify that a test fails for each
- [x] 3.3 Verify that every scenario has a test of the same name

## 4. Needs ADCIRC

- [ ] 4.1 Run ADCIRC for a short period with an exported file, and verify that it starts, reaches the end and reports the expected storm position
