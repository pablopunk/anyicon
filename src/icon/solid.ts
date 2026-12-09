/** Solids: a top face pushed down, drawn as its top and the sides that face the viewer. */
import { round } from "./geometry";
import type { Point, Shape } from "./model";
import { mix } from "./styles/emblem";

/**
 * An isometric rectangle centered on (cx, cy): `width` runs down-right and `depth` down-left, `angle` degrees below
 * horizontal. Corners: back, right, front, left. `radius` rounds them (one for all, or one each in that order), in the
 * rectangle's own plane, so a rounded corner stays round in perspective.
 */
export function isoRect(cx: number, cy: number, width: number, depth: number, angle = 30, radius: number | number[] = 0): Point[] {
  const t = (angle * Math.PI) / 180;
  const u = { x: Math.cos(t), y: Math.sin(t) };
  const v = { x: -Math.cos(t), y: Math.sin(t) };
  const back = { x: cx - (width * u.x + depth * v.x) / 2, y: cy - (width * u.y + depth * v.y) / 2 };
  const at = (w: number, d: number) => ({ x: round(back.x + w * u.x + d * v.x), y: round(back.y + w * u.y + d * v.y) });
  const radii = Array.isArray(radius) ? [0, 1, 2, 3].map((i) => radius[i] ?? 0) : [radius, radius, radius, radius];
  const most = Math.min(width, depth) / 2;
  // Each corner: where it is, which way is inward, and where its quarter arc starts.
  const corners = [
    [0, 0, 1, 1, Math.PI],
    [width, 0, -1, 1, 1.5 * Math.PI],
    [width, depth, -1, -1, 0],
    [0, depth, 1, -1, 0.5 * Math.PI],
  ] as const;
  return corners.flatMap(([w, d, sw, sd, start], i) => {
    const r = Math.min(Math.max(0, radii[i]!), most);
    if (r < 0.05) return [at(w, d)];
    const [cw, cd] = [w + sw * r, d + sd * r];
    return Array.from({ length: 7 }, (_, k) => {
      const a = start + (k / 6) * (Math.PI / 2);
      return at(cw + r * Math.cos(a), cd + r * Math.sin(a));
    });
  });
}

/** The visible sides of `top` pushed `height` down: one quad per edge whose outward normal points down the screen.
 * `facing` is the normal's x: -1 faces left, 1 right. */
export function extrude(top: readonly Point[], height: number): { corners: Point[]; facing: number }[] {
  let area = 0;
  top.forEach((a, i) => {
    const b = top[(i + 1) % top.length]!;
    area += a.x * b.y - b.x * a.y;
  });
  // y grows down, so a positive area runs clockwise on screen.
  const sign = area > 0 ? 1 : -1;
  const sides: { corners: Point[]; facing: number }[] = [];
  top.forEach((a, i) => {
    const b = top[(i + 1) % top.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-6) return;
    const n = { x: (sign * (b.y - a.y)) / length, y: (sign * -(b.x - a.x)) / length };
    if (n.y <= 0.01) return;
    const down = (p: Point) => ({ x: p.x, y: round(p.y + height) });
    sides.push({ corners: [a, b, down(b), down(a)], facing: n.x });
  });
  return sides;
}

/** The faces of a solid, shaded from `base`: lit from the top left, the top catches it (toward `accent`), sides
 * facing left a little less, sides facing right least. */
export function solidFaces(id: string, top: Point[], height: number, base: string, accent: string, shading = 0.6): Shape[] {
  return [
    { id: `${id}.top`, op: "add", corners: top, color: mix(base, accent, 0.35), solid: id },
    ...extrude(top, height).map((side, i) => ({
      id: `${id}.side${i + 1}`,
      op: "add" as const,
      corners: side.corners,
      color: mix(base, "#000000", shading * (0.3 + 0.45 * ((side.facing + 1) / 2))),
      solid: id,
    })),
  ];
}
