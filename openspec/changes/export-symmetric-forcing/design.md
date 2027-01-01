# Design

## Context

See `proposal.md` for the purpose. ADCIRC's behaviour is taken from its source,
`src/nws08.F90`, `src/read_input.F` and `src/global.F` at commit 452678a (10 December
2026), because the manual does not cover these cases:

| Case | What ADCIRC does |
|---|---|
| Run starts before the first fix | Stops |
| Run ends after the last fix | Stops |
| BEST row with zero pressure | Continues with a deficit of 1013 hPa |
| Second BEST row in one hour | Skips it without a message |
| Row with minutes | Ignores the minutes |
| January row after December rows | Places it at the start of the year, before them |
| Technique other than BEST, OFCL or CALM | Stops |
| Blank line | Stops, because the technique is blank |

## Goals / Non-Goals

**Goals:**

- A file that ADCIRC reads as the user meant it, or a clear refusal.
- The same file as OceanMeshStudio for the same best track and period.

**Non-Goals:**

- The generalized vortex, which is change 4.
- Writing a whole `fort.15`. OceanMeshStudio does that.
- Joining a best track to the forecast that follows it.
- CALM rows, which give no wind before a storm. In ADCIRC, winds then begin at full
  strength at the first fix, and that fix gets a wrong forward speed. It is better to start
  the run later, or to run the tides first without wind.

## Decisions

### Write every fix as a BEST row

ADCIRC times OFCL rows by adding up forecast hours from the row before, so they depend on
the last best-track row. A BEST row stands on its own date. The cost is that ADCIRC no
longer stops on a zero pressure, so the export checks for it.

OFCL rows would also work across New Year, where BEST rows fail. That could be added if a
Southern Hemisphere storm needs it. Until then such runs are refused.

### Leave out fixes between hours instead of moving them

Writing a 00:30 landfall at 00:00 would move the storm by up to half an hour, about 10 km
at normal speeds. Leaving it out lets ADCIRC interpolate between its neighbors. Each one
is reported, since a landfall fix may matter.

### Keep one fix on each side of the run

This matches OceanMeshStudio. The fix after the end also protects against rounding in
ADCIRC's clock, which can pass the last fix by a fraction of a second and stop the run.

### Read the file back before returning it

A second reader, written from ADCIRC's format statement and not from the table that the
writer uses, reads the finished text. This catches rows from unusual sources whose commas
are in the right order but not at the right positions.

### Leave the geostrophic switch out of the wind line

For this option ADCIRC reads six values. With waves or ice, it reads a time interval next,
so an extra seventh value would be taken as that interval.

### Command line with Node's own argument parser

The command line holds no track logic. It reads files, calls the library and prints.

## Risks / Trade-offs

- [ADCIRC was not run] → No Fortran compiler is available where this was built. A separate
  Python script follows ADCIRC's reading and timing statements instead. A short real run
  is still needed before relying on the export.
- [ADCIRC's source may change] → The commit is recorded here and in the code.
- [Winds begin suddenly at the run start] → ADCIRC's own ramp covers this.
