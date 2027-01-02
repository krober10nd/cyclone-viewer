/** Cuts the part of the world's coastline that a map needs. */

export interface Box {
  readonly west: number;
  readonly east: number;
  readonly south: number;
  readonly north: number;
}

/** A closed outline as x, y, x, y and so on, in degrees. */
export type Ring = readonly number[];

/** Keeps what is inside the box. Outlines stay closed, along the edge of the box where they were cut. */
export function clipRing(ring: Ring, box: Box): number[] {
  let points = [...ring];
  const cut = (inside: (x: number, y: number) => boolean, meet: (ax: number, ay: number, bx: number, by: number) => [number, number]): void => {
    const out: number[] = [];
    for (let i = 0; i < points.length; i += 2) {
      const j = (i + points.length - 2) % points.length;
      const [ax, ay, bx, by] = [points[j]!, points[j + 1]!, points[i]!, points[i + 1]!];
      if (inside(ax, ay) !== inside(bx, by)) out.push(...meet(ax, ay, bx, by));
      if (inside(bx, by)) out.push(bx, by);
    }
    points = out;
  };
  const atX = (x: number) => (ax: number, ay: number, bx: number, by: number): [number, number] => [x, ay + ((x - ax) / (bx - ax)) * (by - ay)];
  const atY = (y: number) => (ax: number, ay: number, bx: number, by: number): [number, number] => [ax + ((y - ay) / (by - ay)) * (bx - ax), y];
  cut((x) => x >= box.west, atX(box.west));
  cut((x) => x <= box.east, atX(box.east));
  cut((_, y) => y >= box.south, atY(box.south));
  cut((_, y) => y <= box.north, atY(box.north));
  return points;
}

/** Outlines within a box, from the text of data/coastline.json. The box may pass the date line. */
export function coastWithin(text: string, box: Box): number[][] {
  const { rings }: { rings: number[][] } = JSON.parse(text);
  const found: number[][] = [];
  for (const steps of rings) {
    const ring: number[] = [];
    let [x, y] = [0, 0];
    let [west, east, south, north] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < steps.length; i += 2) {
      x += steps[i]!;
      y += steps[i + 1]!;
      ring.push(x / 100, y / 100);
      [west, east] = [Math.min(west, x / 100), Math.max(east, x / 100)];
      [south, north] = [Math.min(south, y / 100), Math.max(north, y / 100)];
    }
    if (north < box.south || south > box.north) continue;
    for (const turn of [-360, 0, 360]) {
      if (east + turn < box.west || west + turn > box.east) continue;
      const cut = clipRing(turn === 0 ? ring : ring.map((v, i) => (i % 2 === 0 ? v + turn : v)), box);
      if (cut.length >= 6) found.push(cut.map((v) => Math.round(v * 100) / 100));
    }
  }
  return found;
}
