/** Lines of equal value on a grid, by marching squares. */

export interface Grid {
  readonly columns: number;
  readonly rows: number;
  /** By rows. */
  readonly values: Float64Array;
}

export type Segment = readonly [x1: number, y1: number, x2: number, y2: number];

/** Line pieces in units of the grid: x along a row, y down the rows. Cells with a missing value are skipped. */
export function contour({ columns, rows, values }: Grid, level: number): Segment[] {
  const found: Segment[] = [];
  for (let j = 0; j + 1 < rows; j++) {
    for (let i = 0; i + 1 < columns; i++) {
      const a = values[j * columns + i]!;
      const b = values[j * columns + i + 1]!;
      const c = values[(j + 1) * columns + i + 1]!;
      const d = values[(j + 1) * columns + i]!;
      if (Number.isNaN(a + b + c + d)) continue;
      const cross = (from: number, to: number): number | null =>
        from >= level !== to >= level ? (level - from) / (to - from) : null;
      const [top, right, bottom, left] = [cross(a, b), cross(b, c), cross(d, c), cross(a, d)];
      const points: [number, number][] = [];
      if (top !== null) points.push([i + top, j]);
      if (right !== null) points.push([i + 1, j + right]);
      if (bottom !== null) points.push([i + bottom, j + 1]);
      if (left !== null) points.push([i, j + left]);
      if (points.length === 2) found.push([...points[0]!, ...points[1]!]);
      else if (points.length === 4) {
        // A saddle. The middle decides which corners belong together.
        const high = (a + b + c + d) / 4 >= level === a >= level;
        const order = high ? [0, 1, 2, 3] : [0, 3, 1, 2];
        found.push([...points[order[0]!]!, ...points[order[1]!]!], [...points[order[2]!]!, ...points[order[3]!]!]);
      }
    }
  }
  return found;
}

/** Value between grid points. */
export function between({ columns, rows, values }: Grid, x: number, y: number): number {
  const i = Math.min(columns - 2, Math.max(0, Math.floor(x)));
  const j = Math.min(rows - 2, Math.max(0, Math.floor(y)));
  const [u, v] = [x - i, y - j];
  const at = (di: number, dj: number): number => values[(j + dj) * columns + i + di]!;
  return (1 - v) * ((1 - u) * at(0, 0) + u * at(1, 0)) + v * ((1 - u) * at(0, 1) + u * at(1, 1));
}
