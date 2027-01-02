# Cyclone Viewer

Prepares tropical cyclone tracks for storm surge modeling: load a best track, forecast or
custom track, check it, edit it, and export forcing for the Advanced Circulation model
(ADCIRC).

The project is being rebuilt. So far there is a tested library for reading, checking,
editing and writing tracks, an export for ADCIRC's symmetric vortex, adjustment to buoys,
stations and satellite winds, and a command line. ADCIRC's asymmetric vortex and a new map
editor come next, in the order given in [the roadmap](openspec/roadmap.md).

## Known errors in the 2025 application

The original application is in `legacy/` for reference. To see it, open `legacy/index.html`
in a browser with a network connection. Do not use its exports in a model:

- From best tracks and forecasts, it reads gusts as the radius of maximum winds. Exported
  files carry this error.
- It draws southeast wind radii in the northwest, and northwest in the southeast, so
  dragging a handle edits the wrong quadrant.
- It discards 50- and 64-knot radii, turns their rows into repeated points, and discards
  all wind radii in forecast files.
- After a wind is edited, the exported file holds both the old and the new value, and the
  old one is used when the file is loaded again.
- It keeps a missing pressure as 0 hPa.

The new library refuses files with the first fault, and asks which column to use for
files with the fourth.

## Using the command line

Needs Node.js 22.18 or newer. It has no other dependencies.

Show what a file holds:

```
node src/cli/cyclone.ts inspect data/bal142024.dat.txt
```

Look for faults that matter to a surge model:

```
node src/cli/cyclone.ts check data/bal142024.dat.txt --vortex symmetric
```

Write `fort.22` for ADCIRC's symmetric vortex (NWS 8), for a stated run period:

```
node src/cli/cyclone.ts export data/bal142024.dat.txt --start 2024-10-05T00:00 --end 2024-10-10T12:00 --out fort.22
```

This also prints the wind line and run length for `fort.15`. A track that ADCIRC would
stop on or misread is refused, with the longest period that can be exported.
[Surge forcing](docs/surge-forcing.md) gives the rules. **The export has not yet been tried
in ADCIRC itself.**

Convert between formats:

```
node src/cli/cyclone.ts convert data/beryl_processed_v2.csv --to best-track --basin AL --number 2 --out beryl.dat
node src/cli/cyclone.ts convert data/bal142024.dat.txt --to custom --out milton.csv
```

Compare a track with buoys and satellite winds, and fit it to them:

```
node src/cli/cyclone.ts compare data/observations/helene-2024-track.dat --stations data/observations/helene-2024-buoys.csv --satellites data/observations/helene-2024-fixes.dat
node src/cli/cyclone.ts adjust data/observations/dorian-2019-track.csv --stations data/observations/dorian-2019-buoys.csv --out dorian-adjusted.csv
```

[Observations](docs/observations.md) gives the formats and where to get data, and
[the technical document](docs/adjusting-to-observations.pdf) the method, evidence and limits.

`node src/cli/cyclone.ts --help` lists every option.

## Using the library

```ts
import { readFileSync, writeFileSync } from 'node:fs';
import { editTrack, readBestTrackFile, validateTrack, writeBestTrack } from './src/core/index.ts';

const { tracks, issues, refused } = readBestTrackFile(readFileSync('data/bal142024.dat.txt', 'utf8'));
const track = tracks[0]!;

for (const f of validateTrack(track, 'symmetric').findings) {
  console.log(new Date(f.time).toISOString(), f.grade, f.reason);
}

const edited = editTrack(track, {
  fixIndex: 23,
  quantity: 'maxWindRadiusM',
  value: 25 * 1852,
  origin: 'manual',
  reason: 'aircraft report',
});
const { text, roundings } = writeBestTrack(edited);
writeFileSync('milton-edited.dat', text);
```

- [File formats](docs/file-formats.md): fields, column names, units, zeros and blanks
- [Track checks](docs/checks.md): what is checked, and why
- [Surge forcing](docs/surge-forcing.md): what the ADCIRC export does, and what ADCIRC ignores
- [Observations](docs/observations.md): station tables, satellite fixes, and adjustment
- [Buoys in hurricanes](docs/buoys-in-hurricanes.md): real storms to test with

## Development

```
npm test        # needs no installed packages
npm install     # two packages, only for type checking
npm run check   # types
```

Expected values in `tests/reference/` come from
[OceanMeshStudio](https://github.com/krober10nd/OceanMeshStudio), not from this code. See
`scripts/make_reference.py`.

Changes are planned with [OpenSpec](https://github.com/Fission-AI/OpenSpec), in `openspec/`.

## License

MIT. See [LICENSE.md](LICENSE.md).
