# Design

## Context

Everything about ADCIRC is from its source at commit 452678a: `src/read_input.F` for the order of
fort.15, `src/ramp.F90`, `src/nws08.F90`, and `NWS20GET` in `src/wind.F`.

## Decisions

**Edit a working fort.15, and do not write one.** Solver settings, friction and boundary tides belong to
the mesh. Every line that does not depend on the dates stays exactly as it was, with its comments.

**Clip by the center and the mesh.** The track is kept where the center is within 300 km of a node. That
is about the reach of gales in a hurricane. A mesh of a whole ocean would keep nearly all of a track, so a
circle can be given instead. The start moves earlier if 34 knots would reach the water before the wind has
ramped up. The end is when the center leaves the buffer, and at most an hour before the track ends.

**Ramps.** NRAMP 8 gives wind and pressure a ramp of their own that begins with the storm. Tides keep the
ramp in the user's fort.15, or 10 days, and 5 more days to settle. ADCIRC's guide gives 5 to 30 days for
tides and 0.5 to 2 for wind. Wind uses 0.5. A ramp reaches 0.96 at its end.

**Calm air before the storm.** ADCIRC needs a track that covers the whole run. The symmetric vortex reads
`CALM` rows for this. The last one lies on the track before the first fix, because ADCIRC takes the motion
at a fix from the row before it.

**The generalized vortex needs two ordinary rows before `CALM`.** See below. In those two hours the ramp
is zero, so the storm has no effect.

**Two runs need two track files for the generalized vortex.** The symmetric vortex reads dates. The
generalized one counts hours from where a run starts, also after a hot start.

**Nodal factors** come from Doodson's series (Pugh, 1987), in the middle of the run, and the argument at its
start. They agree with OceanMeshStudio's to 0.01 and 1 degree for the eight main constituents. It has no
nodal variation for MM and MF, and these series do. A constituent that is not known is left as it was, with
a notice.

**The length of the run is rounded up** in its tenth digit, because ADCIRC rounds the number of steps down.

## What ADCIRC does that a user may not expect

- **A `CALM` row in force at the first call stops the generalized vortex.** `NWS20GET` returns before it sets
  `firstCall = 1`. At the next time step it allocates the same arrays and reads the file again. Found by running
  the source in translation.
- **For one step after each fix, the symmetric storm is out of place.** `GetHollandStormData` places it with
  the weight of the step before, which is close to 1, on the new interval. So it stands at the next fix.

## Risks

- No file has been run in ADCIRC. They were read by its source text in translation.
- River flow (fort.20), water levels (fort.19) and waves have dates in files that are not changed here. There is a notice.
- Runs in three dimensions, with sea ice, or on meshes that are not in degrees are refused.
