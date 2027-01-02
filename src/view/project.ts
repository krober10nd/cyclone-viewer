/** A project: the files, the user's choices and the last fit, as one file to go on from later. */
import type { Adjustment, Edit, FitTo, Vortex } from '../core/index.ts';
import type { FileKind } from './files.ts';

const FORMAT = 'cyclone-viewer project';
const VERSION = 1;

export interface OpenedFile {
  readonly name: string;
  readonly kind: FileKind;
  readonly text: string;
}

/** What is kept of a fit. The track is made again from the file and the edits. */
export interface KeptFit {
  readonly madeAt: string;
  /** The choices that it was made with. */
  readonly choices: string;
  readonly edits: readonly Edit[];
  readonly values: Adjustment['values'];
  readonly check: Adjustment['check'];
  readonly checkBefore: Adjustment['checkBefore'];
  readonly checkAfter: Adjustment['checkAfter'];
  readonly supported: boolean | null;
  readonly fitTo: FitTo;
}

export interface Project {
  readonly name: string;
  readonly savedAt: string;
  readonly files: readonly OpenedFile[];
  readonly vortex: Vortex;
  readonly keepWind: boolean;
  readonly fitTo: FitTo;
  readonly discard: readonly string[];
  readonly run: Readonly<Record<string, string>>;
  readonly time: number;
  readonly tab: string;
  readonly fit: KeptFit | null;
}

export const composeProject = (project: Project): string => JSON.stringify({ format: FORMAT, version: VERSION, ...project });

export const isProject = (text: string): boolean => text.slice(0, 200).includes(`"format":"${FORMAT}"`);

export function readProject(text: string): Project {
  let p: Project & { version: number };
  try {
    p = JSON.parse(text);
  } catch {
    throw new SyntaxError('the project file is damaged');
  }
  if (!isProject(text) || !Array.isArray(p.files) || !Array.isArray(p.discard)) throw new SyntaxError('this is not a project of Cyclone Viewer');
  if (p.version > VERSION) throw new SyntaxError('this project was saved by a newer version of Cyclone Viewer');
  return p;
}
