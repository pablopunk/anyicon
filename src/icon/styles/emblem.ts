/**
 * "emblem": the shapes drawn as one solid body with round corners, a rim, a drop shadow and a fine dot texture
 * inside. The dots are decoration on the shape, not the shape (the opposite of "dotted"), so the mark's own dots are
 * not drawn: the texture comes from the shapes at render time.
 *
 * Every layer is the same silhouette at a different depth `level` from its outer edge: the add shapes grow by
 * `radius + rim - level` with round joins (that also rounds the corners), and the cut shapes grow by `level`.
 */
import { round, shapesForBox } from "../geometry";
import { emblemOf, type Mark, type Shape } from "../model";
import type { MarkPaint, MarkSvg, Style } from "./index";

/** Mix two #hex colors; `t` 0 is `a`, 1 is `b`. */
export function mix(a: string, b: string, t: number): string {
  const parse = (hex: string) => {
    const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&").slice(1) : hex.slice(1, 7);
    return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  };
  const [x, y] = [parse(a), parse(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** Relative luminance of a #hex color, 0–1. */
function luminance(hex: string): number {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&").slice(1) : hex.slice(1, 7);
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

const pathOf = (shape: Shape) => `M${shape.corners.map((c) => `${round(c.x)} ${round(c.y)}`).join("L")}Z`;

/** The silhouette at `level`: SVG drawing `fill` inside it, as plain paths (no cuts) or through a mask. */
function silhouette(shapes: readonly Shape[], grow: number, level: number, fill: string, id: string, box: number, defs: string[]): string {
  const adds = shapes.filter((s) => s.op === "add").map(pathOf).join("");
  const cuts = shapes.filter((s) => s.op === "cut").map(pathOf).join("");
  const out = Math.max(0, grow - level);
  const stroke = (paint: string, width: number) =>
    width > 0 ? ` stroke="${paint}" stroke-width="${round(2 * width)}" stroke-linejoin="round"` : "";
  if (!cuts) return `<path d="${adds}" fill="${fill}"${stroke(fill, out)}/>`;
  const maskId = `${id}k${round(level * 1000, 0)}`;
  defs.push(
    `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}"><path d="${adds}" fill="#fff"${stroke("#fff", out)}/><path d="${cuts}" fill="#000"${stroke("#000", level)}/></mask>`,
  );
  return `<rect x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}" fill="${fill}" mask="url(#${maskId})"/>`;
}

/**
 * The one-color silhouette when some shapes are marked `mono`: every add shape in drawing order, white into a mask
 * (grown with round corners like the body) or black for a "hole" (grown only by the corner radius, so a ring of body
 * stays around it); "hide" shapes are skipped; a "gap" shape (and each solid) first cuts a `seam`-wide outline around
 * itself into what is behind. Cuts punch through last, as in the body.
 */
function monoSilhouette(shapes: readonly Shape[], grow: number, radius: number, fill: string, id: string, box: number, seam: number): MarkSvg {
  const grown = (shape: Shape, paint: string, by: number) =>
    `<path d="${pathOf(shape)}" fill="${paint}"${by > 0 ? ` stroke="${paint}" stroke-width="${round(2 * by)}" stroke-linejoin="round"` : ""}/>`;
  const layers = shapes.map((shape, i) => {
    if (shape.op === "cut" || shape.mono === "hide") return "";
    // A solid in front of something cuts a gap around itself first, so separate pieces stay separate.
    let gap = "";
    if (shape.solid && i > 0 && shapes[i - 1]!.solid !== shape.solid)
      gap = shapes.filter((s) => s.solid === shape.solid && s.mono !== "hide").map((s) => grown(s, "#000", grow + seam)).join("");
    else if (shape.mono === "gap" && i > 0) gap = grown(shape, "#000", grow + seam);
    return gap + (shape.mono === "hole" ? grown(shape, "#000", radius) : grown(shape, "#fff", grow));
  });
  const cuts = shapes.filter((s) => s.op === "cut").map((s) => grown(s, "#000", 0));
  // A solid's seams as thin gaps, so its faces still read without their colors.
  const seams = seamPath(foldsOf(shapes.filter((s) => s.mono !== "hide")));
  if (seams) cuts.push(`<path d="${seams}" fill="none" stroke="#000" stroke-width="${round(seam)}" stroke-linecap="butt"/>`);
  const maskId = `${id}mono`;
  return {
    defs: `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}">${layers.join("")}${cuts.join("")}</mask>`,
    body: `<rect x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}" fill="${fill}" mask="url(#${maskId})"/>`,
  };
}

/** Light comes from the top, a little from the left. */
const LIGHT = (() => {
  const x = -0.45, y = -0.89, l = Math.hypot(x, y);
  return { x: x / l, y: y / l };
})();

type Vec = { x: number; y: number };
/** A piece of the band around the outline. `light` is how much it faces the light (-1 to 1); a piece along an edge may
 * also blend toward its neighbours' light at an inner corner (`blend`, along the edge from `from` to `to`). */
type Piece = { points: Vec[]; light: number; blend?: { from: Vec; to: Vec; stops: [number, number][] } };

const facing = (n: Vec) => n.x * LIGHT.x + n.y * LIGHT.y;
const unit = (t: number): Vec => ({ x: Math.cos(t), y: Math.sin(t) });
const plus = (p: Vec, n: Vec, d: number): Vec => ({ x: p.x + n.x * d, y: p.y + n.y * d });

/**
 * The band from `inner` to `outer` units off the outline (positive is outside), cut into pieces that each face one way,
 * so strokes and shading change along the outline the way a bevel catches light. Each edge gives a strip; where two
 * strips would overlap (outside an inner corner, inside an outer one) they meet on the corner's bisector, and where
 * they would leave a gap (outside an outer corner, inside an inner one) a fan turns from one edge's light to the next.
 * At inner corners, where a fan can't turn the color, each strip blends toward the corner's middle light instead.
 */
function facets(shapes: readonly Shape[], inner: number, outer: number): Piece[] {
  const pieces: Piece[] = [];
  const BLEND = 1.6;
  // Seams between the faces of a solid are inside the body: no band along them, nor around their ends.
  const seams = seamsOf(shapes);
  for (const shape of shapes) {
    const c = shape.corners;
    let area = 0;
    for (let i = 0; i < c.length; i++) area += c[i]!.x * c[(i + 1) % c.length]!.y - c[(i + 1) % c.length]!.x * c[i]!.y;
    // Away from the solid: out of an added shape, into a cut one.
    const side = Math.sign(area) * (shape.op === "add" ? -1 : 1);
    const edges = c.map((a, i) => {
      const b = c[(i + 1) % c.length]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const d = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      return { a, b, d, length, n: { x: -d.y * side, y: d.x * side } };
    });
    // Corner i joins edge i to edge i+1 at edge i's end.
    const corners = edges.map((edge, i) => {
      const next = edges[(i + 1) % edges.length]!;
      const convex = edge.d.x * next.n.x + edge.d.y * next.n.y > 0;
      const sum = { x: edge.n.x + next.n.x, y: edge.n.y + next.n.y };
      const length = Math.hypot(sum.x, sum.y) || 1;
      const turn = Math.atan2(edge.n.x * next.n.y - edge.n.y * next.n.x, edge.n.x * next.n.x + edge.n.y * next.n.y);
      return { at: edge.b, convex, bisector: { x: sum.x / length, y: sum.y / length }, turn, from: edge.n, to: next.n };
    });
    /** Where an edge's strip ends at a corner, at offset `d`: on the bisector when strips overlap there. */
    const end = (corner: (typeof corners)[number], n: Vec, d: number): Vec => {
      const overlaps = d > 0 ? !corner.convex : corner.convex;
      if (!overlaps || d === 0) return plus(corner.at, n, d);
      const along = corner.bisector.x * n.x + corner.bisector.y * n.y;
      return plus(corner.at, corner.bisector, d / Math.max(along, 0.2));
    };
    const seam = edges.map((edge) => seams.has(edgeKey(edge.a, edge.b)));
    edges.forEach((edge, i) => {
      if (seam[i]) return;
      const before = corners[(i - 1 + edges.length) % edges.length]!;
      const after = corners[i]!;
      const light = facing(edge.n);
      const points = [end(before, edge.n, inner), end(after, edge.n, inner), end(after, edge.n, outer), end(before, edge.n, outer)];
      const share = Math.min(0.5, BLEND / edge.length);
      const middle = (corner: typeof after) => facing({ x: corner.bisector.x, y: corner.bisector.y });
      const stops: [number, number][] = [];
      if (!before.convex) stops.push([0, middle(before)], [share, light]);
      if (!after.convex) stops.push([1 - share, light], [1, middle(after)]);
      pieces.push({ points, light, ...(stops.length && { blend: { from: edge.a, to: edge.b, stops } }) });
    });
    for (const [i, corner] of corners.entries()) {
      if (seam[i] || seam[(i + 1) % corners.length]) continue;
      const radius = corner.convex ? outer : -inner;
      if (radius <= 0) continue;
      const start = Math.atan2(corner.from.y, corner.from.x);
      const steps = Math.max(1, Math.ceil(Math.abs(corner.turn) / (Math.PI / 18)));
      const sign = corner.convex ? 1 : -1;
      for (let k = 0; k < steps; k++) {
        const [t0, t1] = [start + (corner.turn * k) / steps, start + (corner.turn * (k + 1)) / steps];
        pieces.push({
          points: [corner.at, plus(corner.at, unit(t0), sign * radius), plus(corner.at, unit(t1), sign * radius)],
          light: facing(unit((t0 + t1) / 2)),
        });
      }
    }
  }
  return pieces.sort((a, b) => a.light - b.light);
}

const edgeKey = (a: Vec, b: Vec) => [`${round(a.x, 2)},${round(a.y, 2)}`, `${round(b.x, 2)},${round(b.y, 2)}`].sort().join(" ");

/** Edges that two add shapes of the same solid share. */
function seamsOf(shapes: readonly Shape[]): Set<string> {
  const seen = new Map<string, string>();
  const seams = new Set<string>();
  for (const shape of shapes) {
    if (shape.op !== "add" || !shape.solid) continue;
    shape.corners.forEach((a, i) => {
      const key = edgeKey(a, shape.corners[(i + 1) % shape.corners.length]!);
      const owner = seen.get(key);
      if (owner === shape.solid) seams.add(key);
      else seen.set(key, shape.solid!);
    });
  }
  return seams;
}

/**
 * The seams where a solid's faces fold (a block's top meeting its sides), not the ones inside a curved side, where a
 * round outline's faces meet almost in line. At a seam's end, the faces' next edges run nearly opposite ways when the
 * surface goes on smoothly.
 */
function foldsOf(shapes: readonly Shape[]): string[] {
  const ends = new Map<string, Vec[]>();
  for (const shape of shapes) {
    if (shape.op !== "add" || !shape.solid) continue;
    const c = shape.corners;
    c.forEach((a, i) => {
      const b = c[(i + 1) % c.length]!;
      const key = edgeKey(a, b);
      // The edge leaving the seam's first end (in key order) away from the seam.
      const [first] = key.split(" ");
      const atA = `${round(a.x, 2)},${round(a.y, 2)}` === first;
      const from = atA ? a : b;
      const next = atA ? c[(i - 1 + c.length) % c.length]! : c[(i + 2) % c.length]!;
      const length = Math.hypot(next.x - from.x, next.y - from.y) || 1;
      ends.set(key, [...(ends.get(key) ?? []), { x: (next.x - from.x) / length, y: (next.y - from.y) / length }]);
    });
  }
  const seams = seamsOf(shapes);
  return [...seams].filter((key) => {
    const [p, q] = ends.get(key)!;
    return !p || !q || p.x * q.x + p.y * q.y > -0.9;
  });
}

const seamPath = (keys: Iterable<string>) => [...keys].map((key) => `M${key.replace(" ", "L").replaceAll(",", " ")}`).join("");

type Tint = { color: string; opacity?: number };

/** The pieces as polygons, each painted by its light; blended pieces get a gradient along their edge. */
function polygons(pieces: readonly Piece[], paint: (light: number) => Tint, id: string, defs: string[]): string {
  return pieces
    .map((piece, index) => {
      const points = piece.points.map((p) => `${round(p.x)},${round(p.y)}`).join(" ");
      if (!piece.blend) {
        const { color, opacity } = paint(piece.light);
        return `<polygon points="${points}" fill="${color}"${opacity === undefined ? "" : ` fill-opacity="${round(opacity, 2)}"`}/>`;
      }
      const { from, to, stops } = piece.blend;
      const stop = (offset: number, light: number) => {
        const { color, opacity } = paint(light);
        return `<stop offset="${round(offset)}" stop-color="${color}"${opacity === undefined ? "" : ` stop-opacity="${round(opacity, 2)}"`}/>`;
      };
      defs.push(
        `<linearGradient id="${id}${index}" gradientUnits="userSpaceOnUse" x1="${round(from.x)}" y1="${round(from.y)}" x2="${round(to.x)}" y2="${round(to.y)}">${stops.map(([o, l]) => stop(o, l)).join("")}</linearGradient>`,
      );
      return `<polygon points="${points}" fill="url(#${id}${index})"/>`;
    })
    .join("");
}

/** The span of the add shapes along a direction: where projections onto it start and end. */
function span(shapes: readonly Shape[], grow: number, way: Vec): [number, number] {
  const along = shapes.filter((s) => s.op === "add").flatMap((s) => s.corners.map((c) => c.x * way.x + c.y * way.y));
  return [Math.min(...along) - grow, Math.max(...along) + grow];
}

/** Texture dots over the shapes' area in staggered rows, shrinking by `shrink` along `way`. Their alpha is a mask. */
function texture(shapes: readonly Shape[], grow: number, pitch: number, share: number, shrink: number, way: Vec): string {
  const corners = shapes.filter((s) => s.op === "add").flatMap((s) => s.corners);
  if (!corners.length) return "";
  const left = Math.min(...corners.map((c) => c.x)) - grow;
  const right = Math.max(...corners.map((c) => c.x)) + grow;
  const top = Math.min(...corners.map((c) => c.y)) - grow;
  const bottom = Math.max(...corners.map((c) => c.y)) + grow;
  const [from, to] = span(shapes, grow, way);
  const dots: string[] = [];
  for (let row = 0, y = top + pitch / 2; y < bottom; y += pitch, row++)
    for (let x = left + (row % 2 ? pitch : pitch / 2); x < right; x += pitch) {
      const at = (x * way.x + y * way.y - from) / (to - from || 1);
      dots.push(`<circle cx="${round(x, 2)}" cy="${round(y, 2)}" r="${round((pitch * share * (1 - shrink * 0.7 * at)) / 2)}"/>`);
    }
  return dots.join("");
}

/**
 * A run of shapes painted as one body: consecutive add shapes of the same colors, with every cut. A solid's faces are
 * one run too, and `faces` then gives each face its color.
 */
type Run = { shapes: Shape[]; color: string; edge: string; solid?: string; faces?: { shape: Shape; color: string }[] };

/** Splits the shapes into runs by color (or solid), in drawing order, so a later shape stays on top of an earlier one. */
function runsOf(shapes: readonly Shape[], color: string, edge: string, accent: string): Run[] {
  const cuts = shapes.filter((s) => s.op === "cut");
  const runs: Run[] = [];
  for (const shape of shapes) {
    if (shape.op !== "add") continue;
    const own = shape.color ?? color;
    // A shape with its own color gets a rim of that color lightened toward the light, unless it names one.
    const rim = shape.edge ?? (shape.color ? mix(shape.color, accent, 0.5) : edge);
    const last = runs.at(-1);
    if (shape.solid && last?.solid === shape.solid) {
      last.shapes.splice(last.shapes.length - cuts.length, 0, shape);
      last.faces!.push({ shape, color: own });
    } else if (!shape.solid && last && !last.solid && last.color === own && last.edge === rim)
      last.shapes.splice(last.shapes.length - cuts.length, 0, shape);
    else
      runs.push({ shapes: [shape, ...cuts], color: own, edge: rim, ...(shape.solid && { solid: shape.solid, faces: [{ shape, color: own }] }) });
  }
  return runs;
}

function renderMark(mark: Mark, paint: MarkPaint, icon: Parameters<Style["renderMark"]>[2]): MarkSvg {
  const { box } = mark;
  const scale = box / icon.box;
  const all = scale === 1 ? icon.shapes : shapesForBox(icon.shapes, icon.box, box, icon.dot);
  if (!all.some((s) => s.op === "add")) return { defs: "", body: "" };
  const settings = emblemOf(icon);
  const { accent } = paint;
  // The tile uses the bare id for its own defs.
  const id = `${paint.id}e`;
  /** Real pixels per mark unit, when the size is known. */
  const perUnit = paint.pixels === undefined ? Infinity : paint.pixels / box;
  const radius = settings.radius * scale;
  // The rim keeps at least about a pixel so it doesn't vanish at small sizes.
  const rim = settings.rim > 0 ? Math.max(settings.rim * scale, Math.min(1 / perUnit, 2 * settings.rim * scale)) : 0;
  const grow = radius + rim;
  const defs: string[] = [];
  const body: string[] = [];
  const whole = (level: number, fill: string) => silhouette(all, grow, level, fill, `${id}w`, box, defs);
  const blur = (name: string, deviation: number) =>
    defs.push(
      `<filter id="${id}${name}" filterUnits="userSpaceOnUse" x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}"><feGaussianBlur stdDeviation="${round(deviation)}"/></filter>`,
    );

  // One color for the whole mark (templates, monochrome layers): the silhouette, with the shapes marked `mono` knocked
  // out or left out.
  if (paint.uniform) {
    if (!all.some((s) => s.mono || s.solid)) {
      const silhouetteOnly = whole(0, paint.color); // pushes its defs first
      return { defs: defs.join(""), body: silhouetteOnly };
    }
    return monoSilhouette(all, grow, radius, paint.color, id, box, Math.max(radius, 1.1 / perUnit));
  }
  const runs = runsOf(all, paint.color, settings.edge, accent);

  if (paint.finish !== "flat") {
    // Under every body: one glow and one shadow for the whole mark.
    if (paint.finish === "glow") {
      blur("h", box / 14);
      body.push(`<g filter="url(#${id}h)" opacity=".7">${runs.map((run, i) => silhouette(run.shapes, grow, 0, run.edge, `${id}h${i}`, box, defs)).join("")}</g>`);
    }
    if (settings.shadow > 0) {
      blur("s", box * 0.035);
      body.push(
        `<g filter="url(#${id}s)" opacity="${round(settings.shadow)}" transform="translate(${round(box * 0.01)} ${round(box * 0.035)})">${whole(0, "#000")}</g>`,
      );
    }
  }
  runs.forEach((run, i) =>
    body.push(paintBody(run, { id: `${id}${i}`, box, scale, perUnit, radius, rim, grow, accent, settings, finish: paint.finish, defs })),
  );
  return { defs: defs.join(""), body: body.join("") };
}

type BodyContext = {
  id: string;
  box: number;
  scale: number;
  perUnit: number;
  radius: number;
  rim: number;
  grow: number;
  accent: string;
  settings: ReturnType<typeof emblemOf>;
  finish: MarkPaint["finish"];
  defs: string[];
};

/** One run's body, from the rim in: rim, body, shading, texture, sheen. */
function paintBody(run: Run, context: BodyContext): string {
  const { id, box, scale, perUnit, radius, rim, grow, accent, finish, defs } = context;
  const { shapes, color } = run;
  const settings = { ...context.settings, edge: run.edge };
  const body: string[] = [];
  const at = (level: number, fill: string) => silhouette(shapes, grow, level, fill, id, box, defs);
  /** A mask of the silhouette at `level`. Not a clipPath: clip paths ignore strokes, and the strokes round the shape. */
  const inside = (name: string, level: number) => {
    defs.push(`<mask id="${id}${name}" maskUnits="userSpaceOnUse" x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}">${at(level, "#fff")}</mask>`);
    return `mask="url(#${id}${name})"`;
  };
  const blur = (name: string, deviation: number) =>
    defs.push(
      `<filter id="${id}${name}" filterUnits="userSpaceOnUse" x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}"><feGaussianBlur stdDeviation="${round(deviation)}"/></filter>`,
    );
  const diagonal = (name: string, stops: [number, string, number?][]) =>
    defs.push(
      `<linearGradient id="${id}${name}" gradientUnits="userSpaceOnUse" x1="${round(box * 0.2)}" y1="0" x2="${round(box * 0.8)}" y2="${box}">${stops
        .map(([offset, stop, opacity]) => `<stop offset="${offset}" stop-color="${stop}"${opacity === undefined ? "" : ` stop-opacity="${opacity}"`}/>`)
        .join("")}</linearGradient>`,
    );

  /** The body's fill: one color, or each face of a solid in its own, meeting at the seams. */
  const fillBody = (paintOf: (color: string, name: string) => string) => {
    if (!run.faces) return at(rim, paintOf(color, "b"));
    // The faces grown (so the body's round outer edge is covered), then exact on top (so the seams stay sharp).
    const grown = grow - rim;
    const faces = run.faces.map(({ shape, color }, i) => ({ d: pathOf(shape), fill: paintOf(color, `b${i}`) }));
    const spread = faces.map((f) => `<path d="${f.d}" fill="${f.fill}" stroke="${f.fill}" stroke-width="${round(2 * grown)}" stroke-linejoin="round"/>`);
    // A hairline of light along the seams, where the faces fold: what makes the faces read as one solid.
    let fold = "";
    const width = Math.max(rim * 0.4, 0.8 / perUnit);
    if (rim > 0 && perUnit * box >= 48) {
      const lines = seamPath(foldsOf(run.shapes));
      fold = `<path d="${lines}" fill="none" stroke="${mix(accent, "#ffffff", 0.3)}" stroke-opacity=".55" stroke-width="${round(width)}" stroke-linecap="round"/>`;
    }
    return `<g ${inside("f", rim)}>${spread.join("")}${faces.map((f) => `<path d="${f.d}" fill="${f.fill}"/>`).join("")}${fold}</g>`;
  };

  if (finish === "flat") return at(0, settings.edge) + fillBody((c) => c);

  // Rim: lit by which way each part of it faces. Cream where it faces the light, the edge color across, a deeper
  // copper facing away; softened so the color turns smoothly around the corners.
  if (rim > 0) {
    // The whole silhouette, not a ring: the body covers the middle, so no seam opens between the two.
    const soft = rim * 0.35;
    blur("r", soft);
    const lit = (light: number): Tint => ({
      color: light >= 0 ? mix(settings.edge, mix(accent, "#ffffff", 0.3), 0.85 * light) : mix(settings.edge, color, 0.7 * -light),
    });
    body.push(
      `<g ${inside("q", 0)}>${at(0, settings.edge)}<g filter="url(#${id}r)">${polygons(facets(shapes, -rim, grow + 3 * soft), lit, `${id}rp`, defs)}</g></g>`,
    );
  }
  // Body: lighter copper at the top left to a deep tone at the bottom right.
  body.push(
    fillBody((c, name) => {
      diagonal(name, run.faces ? [[0, mix(c, accent, 0.12)], [0.5, c], [1, mix(c, "#000", 0.2)]] : [[0, mix(c, accent, 0.2)], [0.45, c], [1, mix(c, "#000", 0.35)]]);
      return `url(#${id}${name})`;
    }),
  );

  // The body sits below the rim: in shade under the edges that face the light, catching light along the far edges.
  if (rim > 0 && perUnit * box >= 48) {
    const depth = Math.max(rim * 1.4, 0.9 * scale);
    blur("i", depth * 0.45);
    const shade = (light: number): Tint =>
      light >= 0 ? { color: mix(color, "#000", 0.65), opacity: 0.1 + 0.5 * light } : { color: mix(color, accent, 0.55), opacity: 0.5 * -light };
    body.push(
      `<g ${inside("j", rim)}><g filter="url(#${id}i)">${polygons(facets(shapes, -depth, radius + depth), shade, `${id}ip`, defs)}</g></g>`,
    );
  }

  // Texture, clipped inside the body with a hair of space from the rim. Dropped when its dots would blur.
  // Coarsen fine textures at intermediate sizes, within a limit so tiny marks stay clean.
  const spacing = settings.texture * scale;
  const pitch = Math.min(spacing * 2.5, Math.max(spacing, 1.3 / (settings.textureDot * perUnit)));
  if (box * perUnit >= 48 && pitch > 0 && pitch * settings.textureDot * perUnit >= 1.2) {
    const inner = rim + Math.min(pitch * 0.5, 0.3 * scale);
    // Pale gold where the light lands, warming toward the edge color away from it. Drawn over the shading, so the dots
    // stay bright where the body sinks into shade under a lit edge.
    diagonal("d", [[0, mix(accent, "#ffffff", 0.35)], [0.5, accent], [1, mix(accent, settings.edge, 0.6)]]);
    // Alpha: the stops as a gray ramp along the texture's angle, lifted inside edges that face the light and lowered
    // inside the ones facing away, all inside the body. A luminance mask, so gray is alpha.
    const angle = (settings.textureAngle * Math.PI) / 180;
    const way = { x: Math.cos(angle), y: -Math.sin(angle) };
    const [from, to] = span(shapes, grow, way);
    const stops = settings.textureAlpha.length >= 2 ? settings.textureAlpha : [1, 1];
    const gray = (alpha: number) => {
      const v = Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, "0");
      return `#${v}${v}${v}`;
    };
    defs.push(
      `<linearGradient id="${id}a" gradientUnits="userSpaceOnUse" x1="${round(way.x * from)}" y1="${round(way.y * from)}" x2="${round(way.x * to)}" y2="${round(way.y * to)}">${stops
        .map((alpha, i) => `<stop offset="${round(i / (stops.length - 1))}" stop-color="${gray(alpha)}"/>`)
        .join("")}</linearGradient>`,
    );
    let lift = "";
    if (settings.textureLight > 0) {
      const band = Math.max(3 * scale, pitch * 4);
      blur("l", band * 0.4);
      const strength = settings.textureLight;
      const light = (l: number): Tint => (l >= 0 ? { color: "#fff", opacity: strength * l } : { color: "#000", opacity: strength * -l });
      lift = `<g filter="url(#${id}l)">${polygons(facets(shapes, -band, grow), light, `${id}lp`, defs)}</g>`;
    }
    // On a solid, the faces in shade keep their texture in shade too.
    let shade = "";
    if (run.faces) {
      const brightest = Math.max(...run.faces.map((f) => luminance(f.color)));
      shade = run.faces
        .map((f) => {
          const dim = Math.min(0.85, (1.6 * (brightest - luminance(f.color))) / (brightest || 1));
          return dim > 0.02 ? `<path d="${pathOf(f.shape)}" fill="#000" fill-opacity="${round(dim, 2)}"/>` : "";
        })
        .join("");
    }
    defs.push(
      `<mask id="${id}m" maskUnits="userSpaceOnUse" x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}"><g ${inside("t", inner)}><rect x="${-box}" y="${-box}" width="${3 * box}" height="${3 * box}" fill="url(#${id}a)"/>${lift}${shade}</g></mask>`,
    );
    body.push(
      `<g mask="url(#${id}m)" fill="url(#${id}d)">${texture(shapes, grow - inner, pitch, settings.textureDot, settings.textureShrink, way)}</g>`,
    );
  }

  if (finish === "glass") {
    defs.push(
      `<radialGradient id="${id}g" gradientUnits="userSpaceOnUse" cx="${box * 0.34}" cy="${box * 0.24}" r="${box * 0.74}"><stop stop-color="#fff" stop-opacity=".34"/><stop offset=".46" stop-color="#fff" stop-opacity=".05"/><stop offset=".68" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></radialGradient>`,
    );
    body.push(at(rim, `url(#${id}g)`));
  }
  return body.join("");
}

const family = { skill: "emblem-icons", finishes: ["gradient", "glass", "glow", "flat"] as const, renderMark };

/** The badge alone: solid body, lit rim, shadow. */
export const solidEmblem: Style = {
  ...family,
  id: "solid-emblem",
  name: "Emblem",
  summary: "A solid, badge-like shape with round corners, a lit rim and a drop shadow: drawn from the outlines, no dots.",
};

/** The badge with a fine dot texture inside. Keeps the id "emblem": icons were saved with it before the solid one. */
export const dottedEmblem: Style = {
  ...family,
  id: "emblem",
  name: "Emblem & Dots",
  summary: "The emblem badge with a fine dot texture inside that catches the light: dots as a surface on a solid shape.",
};
