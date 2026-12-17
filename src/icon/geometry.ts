/**
 * Geometry of dotted marks. Shapes are straight-edged outlines; dots fill them row by row, from edge to edge, so
 * diagonals stay straight (the Nevermind dot bolt's `dot-fill.mjs`, generalised to many shapes and holes).
 */
import type { Dot, Grid, Mark, Point, Shape } from "./model";

export const round = (value: number, digits = 3) => Number(value.toFixed(digits));

/** Unit vector of an angle in degrees: 0 points right, 90 points up (y grows downward). */
export function direction(angle: number): Point {
  const radians = (angle * Math.PI) / 180;
  return { x: Math.cos(radians), y: -Math.sin(radians) };
}

/** Lines have no direction, so angles run from 0 up to 180. 0 is flat, and 90 is upright. */
export function angleOf(a: Point, b: Point): number {
  const degrees = (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;
  return (degrees + 360) % 180;
}

export function angleGap(a: number, b: number): number {
  const gap = Math.abs(a - b) % 180;
  return Math.min(gap, 180 - gap);
}

/** Grid slant that makes rows follow an edge at `angle` (rule 3: slant = -pitch × the edge's sideways run per unit down). */
export function slantForAngle(pitch: number, angle: number): number {
  const way = direction(angle);
  if (Math.abs(way.y) < 1e-9) throw new Error("A flat edge cannot set the slant.");
  return round(pitch * (way.x / way.y));
}

/** One step of an outline, from the previous corner. */
export type Step =
  | { x: number; y: number }
  | { angle: number; length: number }
  | { angle: number; toX: number }
  | { angle: number; toY: number }
  /** Run along `angle` until meeting the line through `through` (or the first corner) at `meetAngle`. */
  | { angle: number; meetAngle: number; through?: Point }
  /** A curve to `to`, bending toward `curve` (a quadratic Bézier control point), drawn as short edges. */
  | { curve: Point; to: Point };

/** Short edges per curve: smooth at 1024 px, few enough for the fill and the lighting to stay fast. */
const CURVE_SEGMENTS = 14;

function meet(from: Point, angle: number, through: Point, meetAngle: number): Point {
  const way = direction(angle);
  const back = direction(meetAngle);
  const cross = way.x * back.y - way.y * back.x;
  if (Math.abs(cross) < 1e-9) throw new Error(`Edges at ${angle}° and ${meetAngle}° are parallel and never meet.`);
  const length = ((through.x - from.x) * back.y - (through.y - from.y) * back.x) / cross;
  return { x: from.x + way.x * length, y: from.y + way.y * length };
}

/** Corners from a start point and steps: absolute corners, or edges at known angles (rule 1). */
export function outlineFromSteps(start: Point, steps: readonly Step[]): Point[] {
  const corners: Point[] = [start];
  for (const step of steps) {
    const from = corners[corners.length - 1] as Point;
    let next: Point;
    if ("curve" in step) {
      for (let index = 1; index < CURVE_SEGMENTS; index++) {
        const t = index / CURVE_SEGMENTS;
        const [a, b, c] = [(1 - t) ** 2, 2 * (1 - t) * t, t ** 2];
        corners.push({ x: a * from.x + b * step.curve.x + c * step.to.x, y: a * from.y + b * step.curve.y + c * step.to.y });
      }
      next = step.to;
    } else if ("x" in step && "y" in step) next = { x: step.x, y: step.y };
    else if ("length" in step) {
      const way = direction(step.angle);
      next = { x: from.x + way.x * step.length, y: from.y + way.y * step.length };
    } else if ("toX" in step) {
      const way = direction(step.angle);
      if (Math.abs(way.x) < 1e-9) throw new Error(`An edge at ${step.angle}° never reaches x = ${step.toX}.`);
      const length = (step.toX - from.x) / way.x;
      next = { x: step.toX, y: from.y + way.y * length };
    } else if ("toY" in step) {
      const way = direction(step.angle);
      if (Math.abs(way.y) < 1e-9) throw new Error(`An edge at ${step.angle}° never reaches y = ${step.toY}.`);
      const length = (step.toY - from.y) / way.y;
      next = { x: from.x + way.x * length, y: step.toY };
    } else next = meet(from, step.angle, step.through ?? start, step.meetAngle);
    corners.push(next);
  }
  const last = corners[corners.length - 1] as Point;
  if (corners.length > 2 && Math.hypot(last.x - start.x, last.y - start.y) < 1e-6) corners.pop();
  return corners.map(({ x, y }) => ({ x: round(x), y: round(y) }));
}

export function ellipse(cx: number, cy: number, rx: number, ry: number, segments = 48): Point[] {
  return Array.from({ length: segments }, (_, index) => {
    const t = (index / segments) * 2 * Math.PI;
    return { x: round(cx + rx * Math.cos(t)), y: round(cy + ry * Math.sin(t)) };
  });
}

/** A regular polygon; `rotation` 0 puts a corner straight up. */
export function regularPolygon(cx: number, cy: number, radius: number, sides: number, rotation = 0): Point[] {
  return Array.from({ length: sides }, (_, index) => {
    const t = ((rotation + (index * 360) / sides - 90) * Math.PI) / 180;
    return { x: round(cx + radius * Math.cos(t)), y: round(cy + radius * Math.sin(t)) };
  });
}

/** Edge angles of an outline, for reporting and line snapping. */
export function edgeAngles(corners: readonly Point[]): number[] {
  return corners.map((a, index) => round(angleOf(a, corners[(index + 1) % corners.length] as Point), 1));
}

/** Where a row crosses an outline, from left to right. */
export function crossings(corners: readonly Point[], y: number): number[] {
  return corners
    .flatMap((a, index) => {
      const b = corners[(index + 1) % corners.length] as Point;
      if (a.y <= y === b.y <= y) return [];
      return [a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)];
    })
    .sort((a, b) => a - b);
}

type Span = [number, number];

function insideSpans(corners: readonly Point[], y: number): Span[] {
  const edges = crossings(corners, y);
  const spans: Span[] = [];
  for (let index = 0; index + 1 < edges.length; index += 2)
    spans.push([edges[index] as number, edges[index + 1] as number]);
  return spans;
}

function union(spans: Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const out: Span[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else out.push([...span]);
  }
  return out;
}

function subtract(spans: Span[], cuts: Span[]): Span[] {
  let result = spans;
  for (const [cutLeft, cutRight] of cuts) {
    result = result.flatMap(([left, right]): Span[] => {
      if (cutRight <= left || cutLeft >= right) return [[left, right]];
      const pieces: Span[] = [];
      if (cutLeft > left) pieces.push([left, cutLeft]);
      if (cutRight < right) pieces.push([cutRight, right]);
      return pieces;
    });
  }
  return result;
}

/** Where a row is inside the shapes: the union of `add` outlines minus the `cut` ones. */
export function rowSpans(shapes: readonly Shape[], y: number): Span[] {
  const adds = union(shapes.filter((s) => s.op === "add").flatMap((s) => insideSpans(s.corners, y)));
  const cuts = union(shapes.filter((s) => s.op === "cut").flatMap((s) => insideSpans(s.corners, y)));
  return subtract(adds, cuts);
}

/** Dots below this share of the full size are dropped (rule 2). */
export const MIN_DOT_SHARE = 0.36;

/**
 * Runs dots from edge to edge, so both edges stay straight. Of the two counts that fit (floor and ceil of
 * (width+gap)/pitch) it takes the one whose spacing is closest to the pitch, so a row never opens a hole.
 * size = min(dot, (width+gap)/count − gap): a tight row shrinks its dots and keeps the gap.
 */
export function fillSpan(left: number, right: number, y: number, pitch: number, dot: number): Dot[] {
  const width = right - left;
  const gap = pitch - dot;
  const layout = (count: number) => {
    const size = Math.min(dot, (width + gap) / count - gap);
    // A lone dot's "step" is the pitch plus the room it leaves empty.
    const step = count > 1 ? (width - size) / (count - 1) : pitch + width - size;
    return { count, size, step };
  };
  const fits = Math.max(1, (width + gap) / pitch);
  const [few, many] = [layout(Math.floor(fits)), layout(Math.ceil(fits))];
  const best = many.size >= dot * MIN_DOT_SHARE && Math.abs(many.step - pitch) < Math.abs(few.step - pitch) ? many : few;
  if (best.size < dot * MIN_DOT_SHARE) return [];
  const first = left + (best.count > 1 ? best.size : width) / 2;
  return Array.from({ length: best.count }, (_, index) => ({ x: first + index * best.step, y, r: best.size / 2 }));
}

export function rowsOf(grid: Grid, top: number, bottom: number): number[] {
  const rows: number[] = [];
  for (let row = Math.ceil((top - grid.y) / grid.pitch - 1e-9); grid.y + row * grid.pitch <= bottom + 1e-9; row++)
    rows.push(round(grid.y + row * grid.pitch));
  return rows;
}

/** Fills shapes row by row on the grid's rows; in each row the first and last dot touch the edges. */
export function fillShapes(mark: Pick<Mark, "grid" | "dot">, shapes: readonly Shape[]): Dot[] {
  const ys = shapes.filter((s) => s.op === "add").flatMap((s) => s.corners.map((c) => c.y));
  if (ys.length === 0) return [];
  const dots: Dot[] = [];
  for (const y of rowsOf(mark.grid, Math.min(...ys), Math.max(...ys))) {
    for (const [left, right] of rowSpans(shapes, y))
      dots.push(...fillSpan(left, right, y, mark.grid.pitch, mark.dot));
  }
  return shapeColors(
    dots.map(({ x, y, r }) => ({ x: round(x), y: round(y), r: round(r) })),
    shapes,
  );
}

/** Whether a point is inside an outline (on a row through it). */
export const insideShape = (shape: Shape, { x, y }: Point) => insideSpans(shape.corners, y).some(([l, r]) => x >= l - 1e-6 && x <= r + 1e-6);

/**
 * Dots inside a colored add shape take its color; the last shape drawn wins where they overlap. With `only`, only dots
 * inside that shape change (and lose a color it no longer has). Other dots keep theirs.
 */
export function shapeColors(dots: readonly Dot[], shapes: readonly Shape[], only?: string): Dot[] {
  const adds = shapes.filter((s) => s.op === "add");
  if (!only && !adds.some((s) => s.color)) return [...dots];
  return dots.map((dot) => {
    const top = adds.findLast((s) => insideShape(s, dot));
    if (!top || (only !== undefined && top.id !== only) || (!only && !top.color)) return dot;
    const { color: _, ...plain } = dot;
    return top.color ? { ...plain, color: top.color } : plain;
  });
}

export function snapToGrid(grid: Grid, { x, y }: Point): Point {
  const row = Math.round((y - grid.y) / grid.pitch);
  const start = grid.x + grid.slant * row;
  const column = Math.round((x - start) / grid.pitch);
  return { x: round(start + column * grid.pitch), y: round(grid.y + row * grid.pitch) };
}

export function gridPoints(mark: Pick<Mark, "box" | "grid">): Point[] {
  const { box, grid } = mark;
  const points: Point[] = [];
  for (let row = Math.ceil(-grid.y / grid.pitch); grid.y + row * grid.pitch <= box; row++) {
    const start = grid.x + grid.slant * row;
    for (let column = Math.ceil(-start / grid.pitch); start + column * grid.pitch <= box; column++)
      points.push({ x: round(start + column * grid.pitch), y: round(grid.y + row * grid.pitch) });
  }
  return points;
}

/** How far a point is from an outline's edges. */
export function outlineDistance(corners: readonly { x: number; y: number }[], p: { x: number; y: number }): number {
  let best = Infinity;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  });
  return best;
}

/** Steep lines put one dot on every grid row they cross, so they stay part of the grid; others space dots evenly. */
export function lineDots(mark: Pick<Mark, "grid">, start: Point, end: Point, radius: number): Dot[] {
  const { pitch } = mark.grid;
  const height = Math.abs(end.y - start.y);
  let points: Point[];
  if (height >= Math.abs(end.x - start.x) && height >= pitch / 2) {
    const first = snapToGrid(mark.grid, start).y;
    const rows = Math.round((end.y - first) / pitch);
    const slope = (end.x - start.x) / (end.y - start.y);
    points = Array.from({ length: Math.abs(rows) + 1 }, (_, index) => {
      const y = first + Math.sign(rows) * index * pitch;
      return { x: start.x + (y - start.y) * slope, y };
    });
  } else {
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    const count = Math.floor(length / pitch + 0.5);
    points = Array.from({ length: count + 1 }, (_, index) => {
      const share = length ? (index * pitch) / length : 0;
      return { x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share };
    });
  }
  return points.map(({ x, y }) => ({ x: round(x), y: round(y), r: round(radius) }));
}

/** Adds dots, replacing old ones they land on. */
export function layDots(existing: readonly Dot[], dots: readonly Dot[], reach: number): Dot[] {
  const kept = existing.filter((old) => !dots.some((dot) => Math.hypot(dot.x - old.x, dot.y - old.y) < reach));
  return [...kept, ...dots];
}

export type Bounds = { left: number; right: number; top: number; bottom: number };

export function bounds(dots: readonly Dot[]): Bounds | null {
  if (dots.length === 0) return null;
  return {
    left: Math.min(...dots.map((d) => d.x - d.r)),
    right: Math.max(...dots.map((d) => d.x + d.r)),
    top: Math.min(...dots.map((d) => d.y - d.r)),
    bottom: Math.max(...dots.map((d) => d.y + d.r)),
  };
}

export function smallestGap(dots: readonly Dot[]): number {
  let gap = Number.POSITIVE_INFINITY;
  dots.forEach((a, index) => {
    for (const b of dots.slice(index + 1)) gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
  });
  return gap;
}

/** Moves and scales dots, shapes and the grid together, so snapping still lines up. */
export function transformMark<M extends Mark & { shapes?: Shape[] }>(mark: M, scale: number, dx: number, dy: number): M {
  const point = ({ x, y }: Point) => ({ x: round(x * scale + dx), y: round(y * scale + dy) });
  return {
    ...mark,
    dot: round(mark.dot * scale),
    dots: mark.dots.map((d) => ({ ...point(d), r: round(d.r * scale) })),
    grid: {
      pitch: round(mark.grid.pitch * scale),
      slant: round(mark.grid.slant * scale),
      x: round(mark.grid.x * scale + dx),
      y: round(mark.grid.y * scale + dy),
    },
    ...(mark.shapes && { shapes: mark.shapes.map((s) => ({ ...s, corners: s.corners.map(point) })) }),
  };
}

/** Center the dots in the box; with `fit`, also scale them so their longest side is `fit` of the box. */
export function centerMark<M extends Mark & { shapes?: Shape[] }>(mark: M, fit?: number): M {
  const area = bounds(mark.dots);
  if (!area) return mark;
  const longest = Math.max(area.right - area.left, area.bottom - area.top);
  const scale = fit ? (mark.box * fit) / longest : 1;
  return transformMark(
    mark,
    scale,
    mark.box / 2 - ((area.left + area.right) / 2) * scale,
    mark.box / 2 - ((area.top + area.bottom) / 2) * scale,
  );
}

export function mirrorPoint(box: number, axis: "x" | "y", { x, y }: Point): Point {
  return axis === "x" ? { x: round(box - x), y } : { x, y: round(box - y) };
}

/**
 * Coverage tracing (the editor's `dotsFromArtwork`): one dot per grid point, sized by how much of its cell the
 * artwork's alpha covers. `alpha` is a `side`×`side` alpha channel of the artwork drawn over the box.
 */
export function traceCoverage(alpha: Uint8Array, side: number, mark: Pick<Mark, "box" | "grid" | "dot">): Dot[] {
  const perUnit = side / mark.box;
  const half = mark.grid.pitch / 2;
  const radius = mark.dot / 2;
  return gridPoints(mark).flatMap(({ x, y }) => {
    let covered = 0;
    let total = 0;
    for (let dy = -half; dy <= half + 1e-9; dy += half / 5) {
      for (let dx = -half; dx <= half + 1e-9; dx += half / 5) {
        const column = Math.floor((x + dx) * perUnit);
        const row = Math.floor((y + dy) * perUnit);
        total++;
        if (column < 0 || row < 0 || column >= side || row >= side) continue;
        covered += (alpha[row * side + column] as number) / 255;
      }
    }
    const share = covered / total;
    if (share < 0.2) return [];
    return [{ x, y, r: round(radius * Math.min(1, Math.sqrt(share * 1.2))) }];
  });
}

/**
 * The full mark's shapes placed in a smaller box for the simplified mark: scaled about the center so the outline keeps
 * its half-dot margin (scale = (to − dot) / (from − dot)), as the small dot bolt is built.
 */
export function shapesForBox(shapes: readonly Shape[], from: number, to: number, dot: number): Shape[] {
  const scale = (to - dot) / (from - dot);
  return shapes.map((s) => ({
    ...s,
    corners: s.corners.map((c) => ({ x: round((c.x - from / 2) * scale + to / 2), y: round((c.y - from / 2) * scale + to / 2) })),
  }));
}

/** A grid for the small mark: same pitch and slant, with the first row as far below the outline's top as in the full mark. */
export function gridForBox(grid: Grid, shapes: readonly Shape[], from: number, to: number, dot: number): Grid {
  const ys = shapes.filter((s) => s.op === "add").flatMap((s) => s.corners.map((c) => c.y));
  if (ys.length === 0) return grid;
  const top = Math.min(...ys);
  const firstRow = grid.y + Math.ceil((top - grid.y) / grid.pitch - 1e-9) * grid.pitch;
  const scale = (to - dot) / (from - dot);
  const newTop = (top - from / 2) * scale + to / 2;
  return { ...grid, x: round((grid.x - from / 2) * scale + to / 2), y: round(newTop + (firstRow - top)) };
}
