# Proposal

## Why

ADCIRC's symmetric vortex gives every storm the same size in all directions. Real storms are
larger on one side, and satellites see that. ADCIRC's Generalized Asymmetric Holland Model
uses the wind radii of each quadrant. Surge depends on the size of the wind field where it
meets the coast, so the choice matters.

## What Changes

- Calculate the wind and pressure of the Generalized Asymmetric Holland Model as ADCIRC does.
- Write its `fort.22` ready to run, without ADCIRC's separate preprocessor.
- Compare tracks with observations through it, and fit the wind radii in each quadrant.
- Make the fit minimize one stated cost for both vortices, started from two places.
- Correct the checks: ADCIRC does not read the outer pressure for this vortex either.

## Capabilities

### New Capabilities

- `generalized-vortex`: wind and pressure of the Generalized Asymmetric Holland Model
- `generalized-forcing`: its `fort.22` file

### Modified Capabilities

- `track-validation`: outer pressure is not needed, and the radius of maximum winds only
  without wind radii
- `observation-adjustment`: either vortex, and wind radii by quadrant
- `command-line`: the option `--vortex`

## Impact

- Depends on `adjust-to-observations`.
- Numbers of the symmetric fit change slightly, because of the new cost.
- No package is added. Users of the 2025 application lose nothing.
