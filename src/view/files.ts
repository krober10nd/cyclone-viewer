/** Recognizes the files that the viewer opens, by what is in them. */

export type FileKind = 'track' | 'stations' | 'airports' | 'satellites' | 'infrared' | 'mesh' | 'control';

export function kindOf(text: string): FileKind {
  const start = text.replace(/^\uFEFF/, '');
  if (/^\s*\{/.test(start)) return 'infrared';
  const head = start.slice(0, 4000).split(/\r?\n/);
  const whole = (k: number): boolean => /^\s*-?\d+(?=\s|$)/.test(head[k] ?? '');
  // A mesh has two counts, and then nodes with a number, a place and a depth.
  const node = /^\s*1\s+[-+.\deEdD]+\s+[-+.\deEdD]+\s+[-+.\deEdD]+/;
  if (/^\s*\d+\s+\d+(?=\s|$)/.test(head[1] ?? '') && node.test(head[2] ?? '')) return 'mesh';
  // A control file has two lines of text, and then a whole number on each line.
  if ([2, 3, 4, 5, 6, 7, 8, 9, 10, 11].every(whole) && !head[2]!.includes(',')) return 'control';
  const first = start.split(/\r?\n/).find((l) => l.trim() !== '' && !l.startsWith('#')) ?? '';
  // Fixes carry minutes in their date, and best tracks do not.
  if (/^\s*[A-Z]{2}\s*,\s*\w{1,3}\s*,\s*\d{12}\s*,/.test(first)) return 'satellites';
  const columns = first.toLowerCase().split(',').map((c) => c.trim());
  if (columns.includes('station') && columns.includes('valid')) return 'airports';
  if (columns.includes('station')) return 'stations';
  return 'track';
}

/** What each kind is called on the screen. */
export const KIND_NAMES: Readonly<Record<FileKind, string>> = {
  track: 'track',
  stations: 'buoys and stations',
  airports: 'airport reports',
  satellites: 'satellite winds',
  infrared: 'infrared images',
  mesh: 'mesh',
  control: 'fort.15',
};
