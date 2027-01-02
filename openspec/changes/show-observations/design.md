# Design

## Decisions

**One page, made by the command line.** `view` joins the library, the viewer, the coastline and
the files into one page. `src/view/bundle.ts` joins the modules, with Node's own removal of
types. It knows the few forms of import and export used here, and stops at any other.

**Draw the globe directly.** An orthographic view on a canvas needs about 400 lines and no
package. It serves every basin, and has no gap at 180 degrees.

**The same code for display, comparison, fit and export.** The wind on the screen is the wind
of ADCIRC's vortex, as a 10-minute average at 10 m. It is sampled on rings around the center,
which are closer together near the eye.

**Layout after OceanMeshStudio:** layers on the left, the map, steps on the right, and a status
line. Only the arrangement was followed. Its license differs, and no code was copied.

**Colors.** Wind has one scale for barbs, shading and wind radii, with steps at the warning
thresholds and the Saffir-Simpson categories. Before is orange and after is blue everywhere. A
judgment is always given in words too.

**Judgment.** A difference from the track is divided by the expected error of the observation
and the track together. Limits of 2 and 3.5 standard deviations are usual for background checks
in weather analysis, and are in `ASSESSMENT`. A station that is wrong all the time is found by
the share of its readings.

**Airport wind is not fitted.** The vortex gives wind over open sea. Wind over land is weaker by
an amount that depends on the ground around each airport.

**Infrared images are a picture only.** An intensity from cloud patterns would not be an
independent observation, because best tracks use it already. The temperature steps of the
shades are those of the "BD" curve (Dvorak, 1984, NOAA Technical Report NESDIS 11).

**Fitting runs beside the page** in a worker, so that the map stays usable.

**Tests in a real browser** use its own protocol through Node, without a package. They are
skipped where there is no Chrome or Chromium.

## Risks

- The steps of the "BD" curve were written from knowledge of the technique. They should be
  compared with the report.
- `imagery` was tested against the form of the archive's answer, not over a connection from the
  command itself. The page for one image was read through a browser.
- Gusts are read and not shown.
