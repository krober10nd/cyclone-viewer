# Tasks

## 1. Files

- [x] 1.1 Read a mesh and its boundaries, and verify with a mesh written by OceanMeshStudio
- [x] 1.2 Read and edit fort.15, and verify that only the intended lines change, with and without wind, rivers and netCDF
- [x] 1.3 Calculate nodal factors, and verify against OceanMeshStudio

## 2. Run

- [x] 2.1 Clip the track to the mesh, and verify with a storm that crosses it
- [x] 2.2 Choose dates and ramps, and verify early gales, short tracks and runs without tides
- [x] 2.3 Write calm air before the storm, and verify by running ADCIRC's text on the files, cold and hot

## 3. Use

- [x] 3.1 Add `prepare`, and verify output, exit codes and written files
- [x] 3.2 Add the mesh and the third step to the viewer, and verify in a browser
- [x] 3.3 Write the user guide, and verify that its commands run

## 4. Needs more than this environment

- [ ] 4.1 Run both files in ADCIRC, in one run and in two
- [ ] 4.2 Report the two findings in the design to ADCIRC's developers
