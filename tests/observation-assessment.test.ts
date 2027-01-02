import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessObservations, compareWithObservations, type Observations, type Reading } from '../src/core/index.ts';
import { storm } from './helpers.ts';

const { track, stations } = storm('dorian-2019');
const changed = (change: (r: Reading) => Reading): Observations => ({ ...stations, readings: stations.readings.map(change) });

test('Observations that the track explains', () => {
  const sources = assessObservations(track, { stations });
  assert.deepEqual(sources.map((s) => s.name), ['41004', '41013', '41025', '41037', '41064']);
  for (const s of sources) {
    assert.notEqual(s.grade, 'doubtful');
    assert.ok(s.pressureHpa! > 0 && s.expectedPressureHpa! > 0 && s.windMps! > 0 && s.expectedWindMps! > 0);
  }
});

test('Station with a wrong calibration', () => {
  const sources = assessObservations(track, { stations: changed((r) => (r.station === '41037' && r.pressureHpa !== null ? { ...r, pressureHpa: r.pressureHpa + 40 } : r)) });
  assert.deepEqual(sources.filter((s) => s.grade === 'doubtful').map((s) => s.name), ['41037']);
  assert.match(sources.find((s) => s.name === '41037')!.reasons.join(), /pressure is \d+\.\d hPa higher than the track's/);
});

test('One jump in a record', () => {
  const at = stations.readings.find((r) => r.station === '41004' && r.pressureHpa !== null && r.pressureHpa < 990)!;
  const sources = assessObservations(track, { stations: changed((r) => (r === at ? { ...r, pressureHpa: r.pressureHpa! + 12 } : r)) });
  const source = sources.find((s) => s.name === '41004')!;
  const reading = source.readings.find((r) => r.time === at.time)!;
  assert.equal(reading.grade, 'doubtful');
  assert.match(reading.reasons.join(), /pressure stands alone/);
  assert.equal(source.readings.filter((r) => r.grade === 'doubtful').length, 1);
  assert.equal(source.grade, 'look');
});

test('Assessment before a comparison', () => {
  const first = compareWithObservations(track, { stations });
  assessObservations(track, { stations });
  assert.deepEqual(compareWithObservations(track, { stations }), first);
});
