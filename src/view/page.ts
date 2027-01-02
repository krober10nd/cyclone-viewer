/** Writes the viewer as one page that needs no network, with or without files in it. */
import { bundle } from './bundle.ts';
import { LOGO } from './logo.ts';
import { BODY, STYLE } from './layout.ts';

export interface StartFile {
  readonly name: string;
  readonly text: string;
}

export interface PageStart {
  readonly files: readonly StartFile[];
  readonly vortex: 'symmetric' | 'generalized';
  readonly discard: readonly string[];
}

/** What the demonstration opens. */
export const DEMO_FILES = [
  ...['track.csv', 'buoys.csv', 'airports.csv', 'fixes.dat', 'infrared.json'].map((f) => `data/observations/dorian-2019-${f}`),
  'data/example-mesh/fort.14',
  'data/example-mesh/fort.15',
];

/** Read gives the text of a file of this project. */
export function composePage(start: PageStart, read: (path: string) => string): string {
  const safe = (json: string): string => json.replaceAll('<', '\\u003c');
  const { version } = JSON.parse(read('package.json')) as { version: string };
  const script = bundle(['src/core/index.ts', 'src/view/app.ts'], read);
  if (/<\/script/i.test(script)) throw new SyntaxError('the script would end the page early');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cyclone Viewer</title>
<style>${STYLE}</style>
</head>
<body>${BODY.replace('VERSION', version).replaceAll('LOGO', LOGO)}
<script type="application/json" id="demo">${safe(JSON.stringify(DEMO_FILES.map((f) => ({ name: f.slice(f.lastIndexOf('/') + 1), text: read(f) }))))}</script>
<script type="application/json" id="start">${safe(JSON.stringify(start))}</script>
<script type="application/json" id="coast">${safe(read('data/coastline.json'))}</script>
<script id="library">
${script}
</script>
<script>$module('src/view/app.ts').start();</script>
</body>
</html>
`;
}
