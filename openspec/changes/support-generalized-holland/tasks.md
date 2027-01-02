# Tasks

## 1. Vortex

- [x] 1.1 Run ADCIRC's source text in translation for Helene, Milton, Beryl and a southern storm, and store the values
- [x] 1.2 Calculate the vortex, and verify rows, wind and pressure against those values
- [x] 1.3 Add a form without steps, and verify that it is close and changes smoothly

## 2. Export

- [x] 2.1 Write the finished file and the preprocessor's input, and verify by reading it back
- [x] 2.2 Refuse or note what ADCIRC would misread, and verify each case
- [x] 2.3 Correct the track checks, and verify that Milton and Beryl give the same findings

## 3. Fit

- [x] 3.1 Fit wind radii by quadrant, and verify recovery of a quadrant that was made wrong
- [x] 3.2 Use one cost with two starts, and verify that the symmetric answer still agrees with separate code
- [x] 3.3 Try both vortices on Dorian, Ike and Helene, and on airports that were left out

## 4. Use

- [x] 4.1 Add `--vortex` and `--preprocessor-input`, and verify output and exit codes
- [x] 4.2 Update the technical document, and verify its numbers against the code
- [x] 4.3 Put likely faults into the code one at a time, and verify that a test fails for each

## 5. Needs more than this environment

- [ ] 5.1 Run `aswip` on the preprocessor's input, and compare it with the finished file
- [ ] 5.2 Run ADCIRC with the finished file, and compare its winds at stations
- [ ] 5.3 Report the sine in `aswip` to ADCIRC's developers
