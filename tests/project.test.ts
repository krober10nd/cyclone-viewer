/** Checks on the project itself: module boundaries, and a test for every scenario in the specs. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { acceptedNames, FIELDS, QUANTITIES } from '../src/core/index.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path: string): string => readFileSync(root + path, 'utf8');

const importsOf = (source: string): string[] =>
  [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!);
const outside = (source: string): string[] => importsOf(source).filter((name) => !name.startsWith('.'));

test('the library imports nothing from outside itself', () => {
  const files = globSync('src/core/**/*.ts', { cwd: root });
  assert.ok(files.length > 5);
  for (const file of files) assert.deepEqual(outside(read(file)), [], file);
});

test('that check notices a bad import', () => {
  assert.deepEqual(outside(`import L from 'leaflet';\nimport { a } from './a.ts';`), ['leaflet']);
});

test('every scenario in the specs has a test of the same name', () => {
  // Before a change is archived its specs are under changes/, and afterwards under specs/.
  const built = {
    'build-track-core': [
      'track-model', 'best-track-files', 'custom-track-files', 'wind-radii-geometry', 'track-validation',
    ],
    'export-symmetric-forcing': ['symmetric-forcing', 'command-line'],
  };
  const capabilities = Object.entries(built).flatMap(([change, names]) => names.map((name) => [change, name] as const));
  for (const [change, capability] of capabilities) {
    const active = `openspec/changes/${change}/specs`;
    const base = existsSync(root + active) ? active : 'openspec/specs';
    const scenarios = [...read(`${base}/${capability}/spec.md`).matchAll(/^#### Scenario: (.+)$/gm)].map((m) => m[1]!);
    const tests = new Set(
      [...read(`tests/${capability}.test.ts`).matchAll(/^test\((['"])(.+?)\1,/gm)].map((m) => m[2]!),
    );
    assert.ok(scenarios.length > 0);
    assert.deepEqual(scenarios.filter((s) => !tests.has(s)), [], capability);
  }
});

test('the documentation lists every accepted column name and every field that is read', () => {
  const text = read('docs/file-formats.md');
  for (const quantity of QUANTITIES) {
    for (const name of acceptedNames(quantity)) {
      const general = name.replace(/_(34|50|64)_kt_winds_(ne|se|sw|nw)/, '_34_kt_winds_ne').replace(/^r(34|50|64)_(ne|se|sw|nw)/, 'r34_ne');
      const stem = general.replace(/_(m|km|nm|mps|kt|hpa)$/, '');
      assert.ok(text.includes(`\`${general}\``) || text.includes(`\`${stem}_\``), name);
    }
  }
  for (const { number } of Object.values(FIELDS).slice(0, 21)) assert.match(text, new RegExp(`^\\| ${number}\\b`, 'm'));
});

test('the documentation lists every check', () => {
  const names = [...read('src/core/validate.ts').match(/export type CheckName =([^;]+);/)![1]!.matchAll(/'([^']+)'/g)];
  assert.ok(names.length > 5);
  for (const [, name] of names) assert.ok(read('docs/checks.md').includes(`\`${name}\``), name);
});
