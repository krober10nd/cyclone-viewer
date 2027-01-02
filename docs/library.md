# Using the library

`src/core` has no dependency, not even on Node, and runs in a browser too. Values are in
metres, metres per second, hectopascals and degrees.

Check a track, edit it and write it back:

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

Judge observations, fit the track and export it:

```ts
import { adjustToObservations, assessObservations, exportGeneralizedForcing, readObservations } from './src/core/index.ts';

const stations = readObservations(readFileSync('buoys.csv', 'utf8'));
const doubtful = assessObservations(track, { stations }, { vortex: 'generalized' }).filter((s) => s.grade === 'doubtful');

const result = adjustToObservations(track, { stations }, { vortex: 'generalized', discard: doubtful.map((s) => s.name) });
if (result.supported) {
  const { text, windLine, notices } = exportGeneralizedForcing(result.track);
  writeFileSync('fort.22', text);
}
```

Discarding whatever looks doubtful, as here, is for a demonstration. Look at it first.

Wind and pressure at a place:

```ts
import { fieldMaker } from './src/core/index.ts';

const field = fieldMaker('symmetric', {})(fixes);
const { eastMps, northMps, pressureHpa } = field.at(Date.parse('2019-09-06T12:00Z'), { latitudeDeg: 35, longitudeDeg: -75.4 })!;
```

The wind is ADCIRC's: a 10-minute average at 10 m.
