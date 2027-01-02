/**
 * Reads a mesh in ADCIRC's format (fort.14): what is needed to plan a run and to read its control file.
 *
 * The format is that of src/mesh.F at commit 452678a.
 */

export interface BoundarySegment {
  /** Null for an open boundary. */
  readonly type: number | null;
  /** Indexes of nodes, from 0. */
  readonly nodes: readonly number[];
}

export interface Mesh {
  readonly title: string;
  readonly longitudeDeg: Float64Array;
  readonly latitudeDeg: Float64Array;
  /** Metres below the datum. Negative on land. */
  readonly depthM: Float64Array;
  /** Mean length of the sides of the elements around each node, in metres. */
  readonly sizeM: Float64Array;
  readonly elements: number;
  readonly boundaries: readonly BoundarySegment[];
  /** How many nodes the open boundaries have together: NETA. */
  readonly openNodes: number;
}

/** Boundaries where the inflow of a river or another flow is given. */
const FLOW = new Set([2, 12, 22, 32, 52]);
/** Nodes for which fort.15 holds a line per flow constituent. */
export const flowNodes = (mesh: Mesh): number =>
  mesh.boundaries.reduce((sum, b) => sum + (b.type !== null && FLOW.has(b.type % 100) ? b.nodes.length : 0), 0);

const METRES_PER_DEGREE = (Math.PI / 180) * 6_371_000;

/** The lines of a text, one at a time. */
export function* linesOfText(text: string): Generator<string> {
  let from = 0;
  while (from < text.length) {
    let to = text.indexOf('\n', from);
    if (to < 0) to = text.length;
    yield text.slice(from, to);
    from = to + 1;
  }
}

/** Takes lines, and not one text, because a large mesh is longer than a text can be. */
export function readMesh(lines: Iterable<string>): Mesh {
  const source = lines[Symbol.iterator]();
  let count = 0;
  const fail = (why: string): SyntaxError => new SyntaxError(`line ${count} of the mesh: ${why}`);
  const line = (what: string): string => {
    const next = source.next();
    count++;
    if (next.done) throw fail(`the file ends before ${what}`);
    return next.value;
  };
  const row = (what: string, least: number): number[] => {
    const text = line(what);
    const cells = text.trim().split(/[\s,]+/);
    const numbers: number[] = [];
    for (const cell of cells) {
      const value = Number(cell.replace(/d/i, 'e'));
      if (cell === '' || !Number.isFinite(value)) break;
      numbers.push(value);
    }
    if (numbers.length < least) throw fail(`${what} should be here, not "${text.trim().slice(0, 40)}"`);
    return numbers;
  };

  const title = line('the title').trim();
  const [elements, nodes] = row('the numbers of elements and nodes', 2) as [number, number];
  if (!(Number.isInteger(elements) && Number.isInteger(nodes) && elements > 0 && nodes > 2)) throw fail('no count of elements and nodes');
  const [longitudeDeg, latitudeDeg, depthM] = [new Float64Array(nodes), new Float64Array(nodes), new Float64Array(nodes)];
  for (let i = 0; i < nodes; i++) {
    const [id, x, y, depth] = row('a node', 4) as [number, number, number, number];
    if (id !== i + 1) throw fail(`node ${i + 1} should be here, not ${id}`);
    if (Math.abs(y) > 90 || Math.abs(x) > 360) {
      throw fail('coordinates are not longitude and latitude. ADCIRC\'s vortices need a mesh in degrees');
    }
    longitudeDeg[i] = x;
    latitudeDeg[i] = y;
    depthM[i] = depth;
  }
  const [sum, sides] = [new Float64Array(nodes), new Uint16Array(nodes)];
  for (let e = 0; e < elements; e++) {
    const [, three, ...corners] = row('an element', 5);
    if (three !== 3) throw fail('an element does not have 3 nodes');
    const [a, b, c] = corners.map((n) => n - 1) as [number, number, number];
    for (const n of [a, b, c]) if (!(n >= 0 && n < nodes)) throw fail(`there is no node ${n + 1}`);
    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      const north = (latitudeDeg[p]! - latitudeDeg[q]!) * METRES_PER_DEGREE;
      const east = (longitudeDeg[p]! - longitudeDeg[q]!) * METRES_PER_DEGREE * Math.cos((latitudeDeg[p]! * Math.PI) / 180);
      const length = Math.hypot(north, east);
      for (const n of [p, q]) {
        sum[n]! += length;
        sides[n]!++;
      }
    }
  }
  const boundaries: BoundarySegment[] = [];
  const segments = (open: boolean): void => {
    const [number] = row(`the number of ${open ? 'open' : 'land'} boundaries`, 1) as [number];
    row('the total number of boundary nodes', 1);
    for (let k = 0; k < number; k++) {
      const [size, type] = row('the size of a boundary', open ? 1 : 2) as [number, number];
      const list: number[] = [];
      for (let i = 0; i < size; i++) {
        const [n] = row('a boundary node', 1) as [number];
        if (!(n >= 1 && n <= nodes)) throw fail(`there is no node ${n}`);
        list.push(n - 1);
      }
      boundaries.push({ type: open ? null : type, nodes: list });
    }
  };
  segments(true);
  segments(false);
  return {
    title,
    longitudeDeg,
    latitudeDeg,
    depthM,
    sizeM: sum.map((s, i) => (sides[i]! > 0 ? s / sides[i]! : Infinity)),
    elements,
    boundaries,
    openNodes: boundaries.reduce((n, b) => n + (b.type === null ? b.nodes.length : 0), 0),
  };
}
