<p align="center"><img src="docs/images/logo.svg" width="380" alt="A wind field drawn as a surface, with buoys above it and a satellite swath across it"></p>

<h1 align="center">Cyclone Viewer</h1>

<p align="center">Checks tropical cyclone tracks against real observations, fits them where the evidence supports it,<br>and writes the wind forcing for storm surge models.</p>

<p align="center">
<a href="https://github.com/krober10nd/cyclone-viewer/actions/workflows/test.yml"><img src="https://github.com/krober10nd/cyclone-viewer/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
&nbsp;Version 1.0.0 &nbsp;·&nbsp; MIT license &nbsp;·&nbsp; no packages to install
</p>

![Hurricane Dorian before and after adjustment, over an infrared image](docs/images/viewer.png)

A storm surge model is only as good as the wind that drives it. That wind usually comes from
a best track, through a formula. Cyclone Viewer shows what the formula makes of a track, sets
it beside what buoys, airports and satellites measured, and corrects the track if that helps.

- **See it on a globe.** Wind barbs, wind speed, isobars and wind radii, over infrared images
  in the shades of the Dvorak technique.
- **Judge the observations first.** Each one gets an automatic first judgment. Click it for
  its time series, and discard it if it is wrong.
- **Fit the track.** Position, wind, pressure and size are adjusted together, each with an
  uncertainty. Every fit is tested on observations that were left out of it.
- **Compare before and after,** side by side or as a difference.
- **Export `fort.22`** for the Advanced Circulation model (ADCIRC): its symmetric vortex
  (option NWS 8) or its Generalized Asymmetric Holland Model (NWS 20), ready to run.

The wind shown is the wind the surge model will use. Both vortices reproduce ADCIRC's own
source code.

## Start

You need [Node.js](https://nodejs.org) 22.18 or newer and a current browser. Nothing else is
installed. Get the code, then write the viewer with Hurricane Dorian in it:

```
git clone https://github.com/krober10nd/cyclone-viewer
cd cyclone-viewer
node src/cli/cyclone.ts view data/observations/dorian-2019-track.csv --stations data/observations/dorian-2019-buoys.csv --airports data/observations/dorian-2019-airports.csv --satellites data/observations/dorian-2019-fixes.dat --infrared data/observations/dorian-2019-infrared.json --out dorian.html
```

Open `dorian.html`. It is one file that works offline, and can be sent to a colleague.
`view --out viewer.html` writes an empty one, into which you drop your own files.

## In the viewer

![Time series at buoy 41025](docs/images/series.png)

1. **Check observations.** The list puts doubtful sources first. Green agrees with the track,
   yellow needs a look, red is doubtful. A wrong track can make a good buoy look doubtful, so
   nothing is discarded for you.
2. **Click a station** on the map for pressure, wind speed and wind direction over time:
   observed, before and after. Click a point to discard that reading.
3. **Adjust track.** Choose the vortex and fit. The page says whether the observations that
   were left out improved.
4. **Save** the adjusted track, `fort.22` before and after, and a table of every change.

Drag to turn the globe and scroll to zoom. The space bar plays the storm. Headings in the
list of layers open and close with a click. It opens on the Atlantic and the East Pacific, and
works in any basin.

## On the command line

Each command starts with `node src/cli/cyclone.ts`. `--help` lists every option.

| Command | What it does |
|---|---|
| `inspect FILE` | Shows what a file holds |
| `check FILE` | Looks for faults that matter to a surge model |
| `convert FILE --to custom` | Converts between best-track files and tables |
| `assess FILE` | Judges each observation |
| `compare FILE` | Gives the track's error at each observation |
| `adjust FILE --out NEW` | Fits the track, and writes it only if the test supports it |
| `export FILE --out fort.22` | Writes forcing, and prints the settings for `fort.15` |
| `view FILE --out PAGE` | Writes the viewer |
| `imagery FILE --out IMAGES` | Downloads infrared images. The only command that uses the network |

For example, to judge Helene's observations, fit Dorian's track and export it:

```
node src/cli/cyclone.ts assess data/observations/helene-2024-track.dat --stations data/observations/helene-2024-buoys.csv --satellites data/observations/helene-2024-fixes.dat
node src/cli/cyclone.ts adjust data/observations/dorian-2019-track.csv --stations data/observations/dorian-2019-buoys.csv --out dorian-adjusted.csv
node src/cli/cyclone.ts export data/observations/dorian-2019-track.csv --vortex generalized --out fort.22
node src/cli/cyclone.ts check data/bal142024.dat.txt
```

Add `--vortex generalized` for the Generalized Asymmetric Holland Model. Observations are
given with `--stations`, `--airports` and `--satellites`, and left out with `--discard`.

## What it reads

| Data | Where to get it |
|---|---|
| Best tracks and forecasts | National Hurricane Center, in the format of the Automated Tropical Cyclone Forecasting system |
| Your own tracks | A table with a header. See [file formats](docs/file-formats.md) |
| Buoys and coastal stations | National Data Buoy Center. See [buoys in hurricanes](docs/buoys-in-hurricanes.md) |
| Airport weather reports | Iowa Environmental Mesonet |
| Satellite winds | Radar imagers, scatterometers and radiometers, as storm fixes |
| Infrared images | GridSat-B1, every 3 hours since 1980 |

[Observations](docs/observations.md) has the formats and links.

## Does it help?

Three storms have been tried. Errors at observations left out of the fit:

| Storm | Fitted to | Symmetric vortex | Generalized vortex |
|---|---|---|---|
| Dorian 2019 | 5 buoys | 5.3 to 2.4 hPa, 12 to 9 knots | 5.0 to 3.1 hPa, 14 to 10 knots |
| Ike 2008 | 4 stations | 5.6 to 4.3 hPa, 15 to 10 knots | 7.5 to 5.2 hPa, 14 to 11 knots |
| Helene 2024 | 7 satellite sources | 10 to 10 knots, not supported | 6.3 to 5.9 knots |

[The technical document](docs/adjusting-to-observations.pdf) has the method, equations,
evidence and limits.

## Before you rely on it

- **No exported file has been run in ADCIRC yet.** They agree with its source code, which was
  followed line by line. Try a known storm first.
- **The adjusted maximum wind is not an estimate of intensity.** It is the value that makes
  the vortex match. For Dorian it is 20 knots lower, which also lowers the surge. Run both
  tracks.
- **Expected errors are first guesses,** and three storms are too few to tune them.
- **Radiometer fix files were not tried:** none could be reached.
- **Tracks are not edited by hand in the viewer yet.** The library can do it, and it is next
  in [the roadmap](openspec/roadmap.md).

## Coming from the 2025 application

Version 1.0.0 is a new program. The old one is kept in `legacy/` until tracks can be edited on
the map. **Do not use its exports in a model:** it reads gusts as the radius of maximum winds,
and swaps southeast and northwest wind radii. [Its notes](legacy/README.md) list the faults.
The new reader refuses files with the first one.

## More

- [Track checks](docs/checks.md): what is checked, and why
- [Surge forcing](docs/surge-forcing.md): what the export does, and what ADCIRC ignores
- [Using the library](docs/library.md) from your own code

## Development

```
npm test        # needs no packages. Browser tests run if Chrome or Chromium is found
npm install     # two packages, only to check types
npm run check
```

Changes are planned with [OpenSpec](https://github.com/Fission-AI/OpenSpec) in `openspec/`.
Every scenario in the requirements has a test of the same name.

## Thanks

Coastlines are from [Natural Earth](https://www.naturalearthdata.com). The layout follows
[OceanMeshStudio](https://github.com/krober10nd/OceanMeshStudio), which also gave reference
values. Track and observation data are from the National Oceanic and Atmospheric
Administration, the University Corporation for Atmospheric Research and the Iowa Environmental
Mesonet.

MIT license. See [LICENSE.md](LICENSE.md).
