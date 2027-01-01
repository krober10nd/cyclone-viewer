# Tasks

## 1. Observations

- [x] 1.1 Read station tables, leave out faulty values with a reason, and verify with the Dorian, Ike and Helene buoys
- [x] 1.2 Bring station wind to 10 m, and verify the factors by hand for 5 m and 122 m
- [x] 1.3 Read satellite passes from fix files, and verify with real scatterometer, radar and radiometer rows

## 2. Vortex

- [x] 2.1 Calculate ADCIRC's symmetric vortex at any place and time
- [x] 2.2 Calculate reference values by running the text of ADCIRC's own source, and verify agreement

## 3. Comparison and fit

- [x] 3.1 Compare a track with stations and passes, and verify against the Dorian trial
- [x] 3.2 Fit a track, and verify against separate code in another language
- [x] 3.3 Weigh sources as a whole, and verify with a faulty station
- [x] 3.4 Test every adjustment on omitted sources, and verify a supported and an unsupported case
- [x] 3.5 Record adjustments as edits with an uncertainty, and verify that they can be undone

## 4. Use

- [x] 4.1 Add `compare` and `adjust`, and verify output, exit codes and written files
- [x] 4.2 Write the technical document, and verify its numbers against the code
- [x] 4.3 Put likely faults into the code one at a time, and verify that a test fails for each

## 5. Needs more than this environment

- [ ] 5.1 Replace the hand-copied observation files with direct downloads, and verify that they agree
- [ ] 5.2 Try real radiometer fix files (Soil Moisture Active Passive, Advanced Microwave Scanning Radiometer)
- [ ] 5.3 Run ADCIRC with an original and an adjusted track, and compare water levels with gauges
