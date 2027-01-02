/** Recognizes the files that the viewer opens, by what is in them. */

export type FileKind = 'track' | 'stations' | 'airports' | 'satellites' | 'infrared';

export function kindOf(text: string): FileKind {
  const start = text.replace(/^\uFEFF/, '');
  if (/^\s*\{/.test(start)) return 'infrared';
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
};
