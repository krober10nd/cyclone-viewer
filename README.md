# Cyclone Viewer

Prepares tropical cyclone tracks for storm surge modeling: load a best track, forecast or
custom track, check it, edit it, and export forcing for the Advanced Circulation model
(ADCIRC).

The project is being rebuilt. So far there is a tested library for reading, checking,
editing and writing tracks. The ADCIRC export, adjustment to observations and a new map
editor come next, in the order given in [the roadmap](openspec/roadmap.md).

## Known errors in the 2025 application

The original application is in `legacy/` for reference. Do not use its exports in a model:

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

## Using the library

Needs Node.js 22.18 or newer. It has no other dependencies.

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

## Development

```
npm install     # only for type checking
npm run check   # types
npm test        # needs no installed packages
```

Expected values in `tests/reference/` come from
[OceanMeshStudio](https://github.com/krober10nd/OceanMeshStudio), not from this code. See
`scripts/make_reference.py`.

Changes are planned with [OpenSpec](https://github.com/Fission-AI/OpenSpec), in `openspec/`.

## License

MIT. See [LICENSE.md](LICENSE.md).
