# Proposal

## Why

A track file alone does not make a run. Its dates must fit the storm, the mesh and the time that
tides and wind need to ramp up, and the same dates stand in many lines of ADCIRC's control file:
run length, ramps, wind, output, and the nodal factors of every tidal constituent. Setting them by
hand is slow, and a mistake gives a surge that looks right and is not.

## What Changes

- Read the mesh (fort.14) and a control file (fort.15) that already works with it.
- Clip the track to where the storm's center is in the mesh or within a buffer of it.
- Choose when the run starts and ends, with time for tides and wind to ramp up.
- Write fort.22 with calm air before the storm, and fort.15 with every line that depends on the dates.
- Offer one run, or a spin-up and a storm run that starts from it and can be repeated with other tracks.
- Do the same in the viewer, with the edge of the mesh on the globe and a picture of the ramps.
- Add a short user guide.

## Capabilities

### New Capabilities

- `run-preparation`: fort.22 and fort.15 for a run on a given mesh

### Modified Capabilities

- `storm-viewer`: the mesh, and a third step that prepares a run

## Impact

- Depends on `show-observations`.
- No package is added. Users of the 2025 application lose nothing.
- A first control file must come from elsewhere, such as OceanMeshStudio.
