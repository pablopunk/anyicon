import { gridPoints, insideShape, MIN_DOT_SHARE, outlineDistance, round } from "./geometry";
import type { Dot, Mark, Point, Shape } from "./model";

/**
 * One candidate per grid position. Seat regular dots first, then try a short shift for
 * clipped cells. Never put extra dots in the normal spaces between rows.
 * clearance is signed (negative outside). Existing foreground dots have priority.
 */
export function fitGrid(mark: Mark, clearance: (p: Point) => number, gap: number, tilt = 0): Dot[] {
  const pitch = mark.grid.pitch;
  const radius = Math.min(mark.dot / 2, (pitch - gap) / 2);
  const minimum = (mark.dot * MIN_DOT_SHARE) / 2;
  // Wider row gaps allow more room to move toward the edge.
  const shift = Math.min(pitch / 3, Math.max((pitch * 2) / 7, pitch - mark.dot));
  const result: Dot[] = [];
  const clipped: Point[] = [];
  // Only nearby dots can constrain a candidate. Include the largest foreground radius.
  const cell = mark.dots.reduce((size, dot) => Math.max(size, radius + dot.r + gap), pitch);
  const buckets = new Map<string, Dot[]>();
  const reserve = (dot: Dot) => {
    const key = `${Math.floor(dot.x / cell)},${Math.floor(dot.y / cell)}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(dot);
    else buckets.set(key, [dot]);
  };
  mark.dots.forEach(reserve);
  const room = (p: Point, limit: number) => {
    let r = Math.min(limit, clearance(p));
    if (r <= -shift) return r;
    const col = Math.floor(p.x / cell);
    const row = Math.floor(p.y / cell);
    for (let x = col - 1; x <= col + 1; x++)
      for (let y = row - 1; y <= row + 1; y++)
        for (const dot of buckets.get(`${x},${y}`) ?? [])
          r = Math.min(r, Math.hypot(p.x - dot.x, p.y - dot.y) - dot.r - gap);
    return r;
  };
  // Fixed ordering gives the same choice at corners where two candidates compete.
  for (const p of gridPoints(mark).sort((a, b) => a.x - b.x || a.y - b.y)) {
    const r = room(p, radius);
    if (r >= minimum) result.push({ ...p, r: round(r) });
    else if (r > -shift) clipped.push(p);
  }
  result.forEach(reserve);
  for (const center of clipped) {
    let best: Dot | undefined;
    for (let i = 0; i < 18; i++) {
      const t = (i * Math.PI) / 9 + tilt;
      const p = { x: round(center.x + shift * Math.cos(t)), y: round(center.y + shift * Math.sin(t)) };
      const r = room(p, round(radius * 0.68, 2));
      if (r >= minimum && (!best || r > best.r)) best = { ...p, r };
    }
    if (best) {
      best.r = round(best.r);
      result.push(best);
      reserve(best);
    }
  }
  return result;
}

/** Fit one layer behind any dots already placed. Cuts always remain open. */
function taperLayer(mark: Mark, shape: Shape, cuts: Shape[]): Dot[] {
  const distance = (s: Shape, p: Point) => outlineDistance(s.corners, p) * (insideShape(s, p) ? 1 : -1);
  const clearance = (p: Point) => {
    let room = distance(shape, p);
    for (const cut of cuts) room = Math.min(room, -distance(cut, p));
    return room;
  };
  const gap = Math.min(mark.grid.pitch / 7, Math.max(0, mark.grid.pitch - mark.dot));
  return fitGrid(mark, clearance, gap).map((dot) => (shape.color ? { ...dot, color: shape.color } : dot));
}

/** Draw the foreground first so a trailing layer cannot cross a visible seam. */
export function fitDots(mark: Mark, shapes: readonly Shape[]): Dot[] {
  const hidden = shapes.filter((shape) => shape.op === "cut");
  const dots: Dot[] = [];
  for (const shape of [...shapes].reverse()) {
    if (shape.op !== "add") continue;
    const layer = taperLayer({ ...mark, dots }, shape, hidden);
    for (const dot of layer) dots.push(dot);
    hidden.push(shape);
  }
  return dots;
}
