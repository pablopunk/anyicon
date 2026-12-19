/** The AI's toolset: every control of the icon is one of these tools. */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Static, type TSchema, Type } from "@earendil-works/pi-ai";
import { defineExtension, defineTool, section, type ToolExecutionApi } from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord";
import {
  angleGap,
  bounds,
  centerMark,
  direction,
  edgeAngles,
  ellipse,
  fillShapes,
  shapeColors,
  gridForBox,
  shapesForBox,
  layDots,
  lineDots,
  mirrorPoint,
  outlineFromSteps,
  regularPolygon,
  round,
  slantForAngle,
  smallestGap,
  snapToGrid,
  type Step,
  traceCoverage,
} from "../src/icon/geometry";
import { styleExample } from "../src/icon/examples";
import { MOSAIC_NAMES } from "../src/icon/mosaic-examples";
import { mosaicOf } from "../src/icon/styles/mosaic";
import { orbitExample } from "../src/icon/orbit";
import { fitDots } from "../src/icon/taper";
import { isoRect, solidFaces } from "../src/icon/solid";
import { blankIcon, emblemOf, FINISHES, GLYPHS, hasMark, isEmblem, type Icon, isColor, type Mark, MONO, MOSAIC_SURFACES, type Point, type Shape, TILE_SHAPES } from "../src/icon/model";
import { STYLES, styleOf } from "../src/icon/styles/index";
import { IconDoc, LibraryDoc, type LibraryItem, plain } from "./docs";
import { exportZipAsync } from "./export-pool";
import { DEFAULT_PREVIEWS, PREVIEW_KINDS, renderPreviews } from "./preview";
import { svgPixels } from "./raster";
import { readSkill, skillsPrompt } from "./skills";

const UNDO_DEPTH = 25;

type Api = ToolExecutionApi;

const text = (value: string) => ({ output: [{ type: "text" as const, text: value }] });

export async function readIcon(api: Pick<Api, "commit" | "conversationId">, context: Context): Promise<Icon> {
  return api.commit(async (tx) => plain((await tx.doc(IconDoc, api.conversationId)).icon), context);
}

function updateLibraryItem(items: LibraryItem[], id: number, title: string) {
  const item = items.find((entry) => entry.id === id);
  if (!item) return;
  // The thumbnail URL uses this timestamp, including when two edits land in one millisecond.
  item.updatedAt = Math.max(Date.now(), item.updatedAt + 1);
  if (item.title !== title) item.title = title;
}

/** Change the icon in one commit: remember the old one for undo and touch the library entry. */
async function editIcon(api: Api, context: Context, change: (icon: Icon) => Icon): Promise<Icon> {
  return api.commit(async (tx) => {
    const doc = await tx.doc(IconDoc, api.conversationId);
    const before = plain(doc.icon);
    const after = plain(change(structuredClone(before)));
    doc.past = [...plain(doc.past), before].slice(-UNDO_DEPTH);
    doc.icon = after;
    const library = await tx.doc(LibraryDoc);
    updateLibraryItem(library.items, Number(api.conversationId), after.name);
    return after;
  }, context);
}

// ---------------------------------------------------------------- reporting

type Which = "full" | "small";

function markOf(icon: Icon, which: Which): Mark {
  if (which === "small") {
    if (!icon.small) throw new Error("There is no small mark yet. Call make_small first.");
    return icon.small;
  }
  return icon;
}

function withMark(icon: Icon, which: Which, mark: Mark): Icon {
  if (which === "small") return { ...icon, small: { box: mark.box, grid: mark.grid, dot: mark.dot, dots: mark.dots } };
  return { ...icon, box: mark.box, grid: mark.grid, dot: mark.dot, dots: mark.dots };
}

function rowsOfDots(mark: Mark): Map<number, number[]> {
  const rows = new Map<number, number[]>();
  mark.dots.forEach((dot, index) => {
    const key = round(dot.y, 2);
    rows.set(key, [...(rows.get(key) ?? []), index]);
  });
  return new Map([...rows].sort((a, b) => a[0] - b[0]));
}

/** Pixel facts that decide legibility: the smallest dot and gap in real pixels at a given rendered size. */
function pixelFacts(mark: Mark, pixels: number): string {
  if (mark.dots.length === 0) return "no dots";
  const perUnit = pixels / mark.box;
  const smallest = Math.min(...mark.dots.map((d) => d.r * 2));
  const gap = mark.dots.length > 1 ? smallestGap(mark.dots) : Number.NaN;
  return `smallest dot ${round(smallest * perUnit, 2)} px, smallest gap ${Number.isFinite(gap) ? round(gap * perUnit, 2) : "-"} px`;
}

function markSummary(icon: Icon, which: Which): string {
  const mark = markOf(icon, which);
  if (icon.style === "mosaic" && which === "full") {
    const { cells, glyphs, surface, gradient } = mosaicOf(icon);
    const base = `Mosaic: box ${icon.box}, ${cells} × ${cells} ${glyphs} grid, surface ${surface}, ${icon.shapes.length} outlines. Tone 0 is paper, 1 is full ink. Small sizes adapt automatically.`;
    return gradient ? `${base}\nMosaic gradient: ${JSON.stringify(gradient)}` : base;
  }
  const rows = rowsOfDots(mark);
  const area = bounds(mark.dots);
  const full = mark.dots.filter((d) => d.r * 2 >= mark.dot - 0.01).length;
  const lines = [
    `${which} mark: box ${mark.box}, grid pitch ${mark.grid.pitch} slant ${mark.grid.slant} origin (${mark.grid.x}, ${mark.grid.y}), dot ${mark.dot}`,
    `${mark.dots.length} dots (${full} full size, ${mark.dots.length - full} shrunk) in ${rows.size} rows: ${[...rows.values()].map((r) => r.length).join(" ")}`,
  ];
  if (area) {
    const cx = round((area.left + area.right) / 2 - mark.box / 2, 2);
    const cy = round((area.top + area.bottom) / 2 - mark.box / 2, 2);
    lines.push(
      `bounds x ${round(area.left, 2)}–${round(area.right, 2)}, y ${round(area.top, 2)}–${round(area.bottom, 2)} (off center by ${cx}, ${cy})`,
    );
    const at = which === "full" ? [32, 16] : [16];
    lines.push(at.map((px) => `at ${px} px: ${pixelFacts(mark, px)}`).join("; "));
  }
  return lines.join("\n");
}

function dotColors(icon: Icon): string {
  const counts = new Map<string, number>();
  for (const dot of icon.dots) if (dot.color) counts.set(dot.color, (counts.get(dot.color) ?? 0) + 1);
  if (counts.size === 0) return "dot colors: all dots take the mark color";
  return `dot colors (full mark): ${[...counts].map(([color, n]) => `${n} ${color}`).join(", ")}; the other ${icon.dots.length - [...counts.values()].reduce((a, b) => a + b, 0)} take the mark color`;
}

/** New dots take the color of the nearest old dot within `reach` (refilling keeps a painted design). */
function keepColors(dots: Mark["dots"], old: readonly Mark["dots"][number][], reach: number): Mark["dots"] {
  if (!old.some((d) => d.color)) return dots;
  return dots.map((dot) => {
    let best: (typeof old)[number] | undefined;
    for (const candidate of old)
      if (!best || Math.hypot(candidate.x - dot.x, candidate.y - dot.y) < Math.hypot(best.x - dot.x, best.y - dot.y)) best = candidate;
    const near = best && Math.hypot(best.x - dot.x, best.y - dot.y) <= reach;
    return near && best!.color && !dot.color ? { ...dot, color: best!.color } : dot;
  });
}

function emblemLine(icon: Icon): string {
  const e = emblemOf(icon);
  return `emblem: radius ${e.radius}, rim ${e.rim} ${e.edge}, shadow ${e.shadow}, texture ${e.texture || "none"} (dot ${e.textureDot} of it, alpha ${e.textureAlpha.join("→")} at ${e.textureAngle}°, shrink ${e.textureShrink}, follows light ${e.textureLight}); the dots above are not drawn in this style`;
}

function iconReport(icon: Icon, withDots: boolean): string {
  const lines = [
    `"${icon.name}" style ${icon.style}${icon.stylePicked ? " (picked by the user: keep it unless they ask for another)" : ""}, finish ${icon.finish}`,
    markSummary(icon, "full"),
    icon.small ? markSummary(icon, "small") + `\n(small mark used below ${icon.smallBelow} px)` : "small mark: none",
    `angles: ${icon.angles.join("°, ") || "none"}${icon.angles.length ? "°" : ""}`,
    `colors: mark ${icon.colors.mark}, accent ${icon.colors.accent}, menu bar ${icon.colors.menubar}`,
    ...(icon.style === "mosaic" ? [] : [dotColors(icon)]),
    ...(isEmblem(icon.style) ? [emblemLine(icon)] : []),
    `tile: ${icon.tile.shape}, ${icon.tile.from} → ${icon.tile.to}, glow ${icon.tile.glow ?? "none"}, rim ${icon.tile.rim}, corner dots ${icon.tile.cornerDots}, mark scale ${icon.tile.scale}`,
  ];
  for (const shape of icon.shapes) {
    if (icon.style === "mosaic" && !withDots) {
      const area = bounds(shape.corners.map((p) => ({...p, r: 0})))!;
      lines.push(`shape ${shape.id} (${shape.op}, tone ${shape.tone ?? 1}, ink ${shape.color ?? (icon.mosaic?.gradient ? "Mosaic gradient" : icon.colors.mark)}) bounds ${area.left},${area.top} to ${area.right},${area.bottom}`);
      continue;
    }
    lines.push(
      `shape ${shape.id} (${shape.op}${shape.tone !== undefined ? `, tone ${shape.tone}` : ""}${shape.color ? `, color ${shape.color}` : ""}${shape.edge ? `, edge ${shape.edge}` : ""}${shape.mono ? `, one-color: ${shape.mono}` : ""}${shape.solid ? `, face of solid ${shape.solid}` : ""}): corners ${shape.corners.map((c) => `(${c.x}, ${c.y})`).join(" ")}; edge angles ${edgeAngles(shape.corners).join("°, ")}°`,
    );
  }
  if (withDots) {
    for (const which of ["full", "small"] as const) {
      if (which === "small" && !icon.small) continue;
      const mark = markOf(icon, which);
      lines.push(`${which} dots by row (index: x, r):`);
      for (const [y, indices] of rowsOfDots(mark))
        lines.push(
          `  y ${y}: ${indices.map((i) => `#${i} ${round(mark.dots[i]!.x, 2)}/${round(mark.dots[i]!.r, 2)}${mark.dots[i]!.color ? ` ${mark.dots[i]!.color}` : ""}`).join("  ")}`,
        );
    }
  }
  return lines.join("\n");
}

const done = (icon: Icon, what: string, which: Which = "full") => text(`${what}\n${markSummary(icon, which)}`);

// ---------------------------------------------------------------- schemas

const P = Type.Object({ x: Type.Number(), y: Type.Number() });
const WhichParam = Type.Optional(
  Type.Union([Type.Literal("full"), Type.Literal("small")], { description: "Which mark to change. Default full." }),
);

function tool<S extends TSchema>(
  name: string,
  description: string,
  parameters: S,
  execute: (args: Static<S>, api: Api, context: Context) => Promise<object>,
  /** Only read-only tools rerun after a crash; an edit might otherwise apply twice. */
  replay: "safe" | "unsafe" = "unsafe",
) {
  return defineTool({ name, description, parameters, replay, execute: execute as never });
}

function rememberAngles(icon: Icon, corners: readonly Point[]): number[] {
  const known = [...icon.angles];
  // Only edges long enough to be designed: a curve's short edges would flood the list.
  const long = edgeAngles(corners).filter((_, i) => {
    const a = corners[i]!, b = corners[(i + 1) % corners.length]!;
    return Math.hypot(b.x - a.x, b.y - a.y) >= 1.5;
  });
  for (const angle of long) {
    if ([0, 90].some((a) => angleGap(a, angle) < 0.3)) continue;
    if (!known.some((a) => angleGap(a, angle) < 0.3)) known.push(angle);
  }
  return known.slice(-12);
}

/** The shapes as the small mark sees them. */
const smallShapes = (icon: Icon, box: number) => shapesForBox(icon.shapes, icon.box, box, icon.dot);
const shapesOf = (icon: Icon, which: Which) => (which === "small" && icon.small ? smallShapes(icon, icon.small.box) : icon.shapes);

// ---------------------------------------------------------------- tools

const getIcon = tool(
  "get_icon",
  "Read the icon: grid, shapes with corners and edge angles, dot counts per row, bounds and centering, smallest dot and gap in real pixels, colors, tile. With dots: true, also every dot (index, x, radius) by row.",
  Type.Object({ dots: Type.Optional(Type.Boolean()) }),
  async (args, api, context) => text(iconReport(await readIcon(api, context), args.dots ?? false)),
  "safe",
);

const setGrid = tool(
  "set_grid",
  "Set the design grid. box: the mark's square in units (32 = the physical pixels of 16 pt at 2x). pitch: row and column spacing. dot: full dot diameter, about ⅔ of the pitch (default 2 on pitch 3); bigger dots touch and look like beads. slant: how far each row shifts right; or slant_angle: the main diagonal edge's angle in degrees, giving slant = -pitch × that edge's run per unit down. x, y: grid origin. reflow moves existing dots with the grid; refill refills the shapes.",
  Type.Object({
    box: Type.Optional(Type.Number({ minimum: 8, maximum: 256 })),
    pitch: Type.Optional(Type.Number({ minimum: 0.5 })),
    dot: Type.Optional(Type.Number({ minimum: 0.2 })),
    slant: Type.Optional(Type.Number()),
    slant_angle: Type.Optional(Type.Number()),
    x: Type.Optional(Type.Number()),
    y: Type.Optional(Type.Number()),
    reflow: Type.Optional(Type.Boolean()),
    refill: Type.Optional(Type.Boolean({ description: "Refill shapes after the change. Default true when there are shapes." })),
    mark: WhichParam,
  }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    const icon = await editIcon(api, context, (icon) => {
      const old = markOf(icon, which);
      const pitch = args.pitch ?? old.grid.pitch;
      const grid = {
        pitch,
        slant: args.slant_angle !== undefined ? slantForAngle(pitch, args.slant_angle) : (args.slant ?? old.grid.slant),
        x: args.x ?? old.grid.x,
        y: args.y ?? old.grid.y,
      };
      let dots = old.dots;
      if (args.reflow) {
        dots = old.dots.map((dot) => {
          const row = (dot.y - old.grid.y) / old.grid.pitch;
          const column = (dot.x - old.grid.x - old.grid.slant * row) / old.grid.pitch;
          return {
            x: round(grid.x + grid.slant * row + column * grid.pitch),
            y: round(grid.y + row * grid.pitch),
            r: round((dot.r * grid.pitch) / old.grid.pitch),
          };
        });
      }
      let mark: Mark = { box: args.box ?? old.box, grid, dot: args.dot ?? old.dot, dots };
      const shapes = which === "small" ? smallShapes(icon, mark.box) : icon.shapes;
      if ((args.refill ?? true) && shapes.length) mark = { ...mark, dots: fillShapes(mark, shapes) };
      return withMark(icon, which, mark);
    });
    return done(icon, "Grid updated.", which);
  },
);

const StepSchema = Type.Union([
  P,
  Type.Object({ angle: Type.Number(), length: Type.Number() }),
  Type.Object({ angle: Type.Number(), toX: Type.Number() }),
  Type.Object({ angle: Type.Number(), toY: Type.Number() }),
  Type.Object({ angle: Type.Number(), meetAngle: Type.Number(), through: Type.Optional(P) }),
  Type.Object({ curve: P, to: P }),
]);

const ShapeColorParams = {
  tone: Type.Optional(Type.Number({ minimum: 0, maximum: 1, description: "Mosaic ink coverage. 1 = dense, 0.5 = midtone, 0 = paper. Later shapes override earlier ones." })),
  color: Type.Optional(
    Type.Union([Type.String(), Type.Null()], {
      description: "This shape's own #hex color, in every style (null: back to the mark color). Kept when the shape is replaced without one.",
    }),
  ),
  edge: Type.Optional(Type.Union([Type.String(), Type.Null()], { description: "Emblem styles: this shape's own rim #hex color (null: derived from its color)." })),
  mono: Type.Optional(
    Type.Union([...MONO.map((m) => Type.Literal(m)), Type.Null()], {
      description:
        "What this add shape becomes in the one-color drawings (menu bar and tray glyphs, Android monochrome, iOS tinted), which otherwise fill every shape solid: 'hole' knocks it out of what is under it, in drawing order (a later shape on top fills again: a ring, a cap inside it); 'hide' leaves it out; 'gap' keeps it solid but cuts a thin gap around it into the shapes behind it, so overlapping pieces (stacked windows, cards, a badge on an icon) stay apart; null: solid again. The colored icon never changes: never add cut or duplicate shapes to make the one-color drawings read. Kept when the shape is replaced without it.",
    }),
  ),
};

function withShapeColors(shape: Shape, args: { tone?: number; color?: string | null; edge?: string | null; mono?: Shape["mono"] | null }): Shape {
  const next = { ...shape };
  if (args.tone !== undefined) next.tone = args.tone;
  if (args.mono === null) delete next.mono;
  else if (args.mono !== undefined) next.mono = args.mono;
  for (const key of ["color", "edge"] as const) {
    const value = args[key];
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else if (!isColor(value)) throw new Error(`${key} must be a #hex color.`);
    else next[key] = value;
  }
  if (next.op === "cut" && (next.color || next.edge)) throw new Error("Cut shapes have no color.");
  if (next.op === "cut" && next.mono) throw new Error("Cut shapes are already holes everywhere: mono is for add shapes.");
  return next;
}

const colorShape = tool(
  "color_shape",
  "Set Mosaic tone (0–1) or give one add shape its own color (and, in the emblem styles, its own rim edge color), e.g. a gold star with purple trails. Works in every style: the emblem styles draw each color as its own lit body; in the dots style the dots inside the shape take the color (the last shape wins where shapes overlap). null returns the shape to the mark color. mono sets what the shape becomes in the one-color drawings (menu bar, tray, monochrome): detail told apart only by color is lost there unless it is a 'hole'.",
  Type.Object({ id: Type.String(), ...ShapeColorParams }),
  async (args, api, context) => {
    const icon = await editIcon(api, context, (icon) => {
      const old = icon.shapes.find((s) => s.id === args.id);
      if (!old) throw new Error(`No shape ${args.id}.`);
      const shapes = icon.shapes.map((s) => (s === old ? withShapeColors(s, args) : s));
      return { ...icon, shapes, dots: shapeColors(icon.dots, shapes, args.id) };
    });
    const shape = icon.shapes.find((s) => s.id === args.id)!;
    return done(icon, `Shape ${args.id}: ${shape.tone !== undefined ? `tone ${shape.tone}, ` : ""}${shape.color ? `color ${shape.color}` : "the mark color"}${shape.edge ? `, edge ${shape.edge}` : ""}${shape.mono ? `, one-color: ${shape.mono}` : ""}.`);
  },
);

const setShape = tool(
  "set_shape",
  [
    "Add or replace a straight-edged outline (by id) and, by default, refill all shapes with dots row by row from edge to edge.",
    "Give exactly one of: corners (absolute points); start + steps (each step an absolute {x,y}, or an edge at an angle: {angle,length}, {angle,toX}, {angle,toY}, or {angle,meetAngle,through?} which runs until it meets the line through `through` (default: the start) at meetAngle — use it to derive a corner from two known edge angles; or a curve {curve:{x,y}, to:{x,y}} that bends toward the curve point on its way to `to`); ellipse {cx,cy,rx,ry}; polygon {cx,cy,radius,sides,rotation}.",
    "Use equal ellipse radii for a circle. In Mosaic, set_mosaic can color that same outline with a gradient.",
    "Angles are degrees: 0 points right, 90 up, 180 left, 270 down (y grows downward). op 'cut' punches a hole. Coordinates are mark units in the full mark's box.",
  ].join(" "),
  Type.Object({
    id: Type.Optional(Type.String({ description: "Shape id; reusing one replaces it. Default: a new id." })),
    op: Type.Optional(Type.Union([Type.Literal("add"), Type.Literal("cut")])),
    corners: Type.Optional(Type.Array(P, { minItems: 3 })),
    start: Type.Optional(P),
    steps: Type.Optional(Type.Array(StepSchema)),
    ellipse: Type.Optional(Type.Object({ cx: Type.Number(), cy: Type.Number(), rx: Type.Number(), ry: Type.Number() })),
    polygon: Type.Optional(
      Type.Object({ cx: Type.Number(), cy: Type.Number(), radius: Type.Number(), sides: Type.Integer({ minimum: 3 }), rotation: Type.Optional(Type.Number()) }),
    ),
    fill: Type.Optional(Type.Boolean({ description: "Refill dots now (replaces hand edits). Default true except for Mosaic." })),
    ...ShapeColorParams,
  }),
  async (args, api, context) => {
    let corners: Point[];
    if (args.corners) corners = args.corners;
    else if (args.start && args.steps) corners = outlineFromSteps(args.start, args.steps as Step[]);
    else if (args.ellipse) corners = ellipse(args.ellipse.cx, args.ellipse.cy, args.ellipse.rx, args.ellipse.ry);
    else if (args.polygon)
      corners = regularPolygon(args.polygon.cx, args.polygon.cy, args.polygon.radius, args.polygon.sides, args.polygon.rotation ?? 0);
    else throw new Error("Give corners, start + steps, ellipse or polygon.");
    if (corners.length < 3) throw new Error("An outline needs at least 3 corners.");
    let id = args.id ?? "";
    const icon = await editIcon(api, context, (icon) => {
      id ||= `s${icon.shapes.length + 1}`;
      while (!args.id && icon.shapes.some((s) => s.id === id)) id = `s${Number(id.slice(1)) + 1}`;
      const old = icon.shapes.find((s) => s.id === id);
      const shape = withShapeColors({ id, op: args.op ?? "add", corners, ...(old?.tone !== undefined && {tone: old.tone}), ...(old?.color && { color: old.color }), ...(old?.edge && { edge: old.edge }), ...(old?.mono && { mono: old.mono }), ...(old?.solid && { solid: old.solid }) }, args);
      const shapes = icon.shapes.some((s) => s.id === id)
        ? icon.shapes.map((s) => (s.id === id ? shape : s))
        : [...icon.shapes, shape];
      const next = { ...icon, shapes, angles: args.ellipse ? icon.angles : rememberAngles(icon, corners) };
      return (args.fill ?? (icon.style !== "mosaic")) ? { ...next, dots: fillShapes(next, shapes) } : next;
    });
    const shape = icon.shapes.find((s) => s.id === id)!;
    const outside = shape.corners.some((c) => c.x < 0 || c.y < 0 || c.x > icon.box || c.y > icon.box);
    return text(
      `Shape ${id}: corners ${shape.corners.map((c) => `(${c.x}, ${c.y})`).join(" ")}; edge angles ${edgeAngles(shape.corners).join("°, ")}°${outside ? "\nWarning: the outline leaves the box." : ""}\n${markSummary(icon, "full")}`,
    );
  },
);

const addSolid = tool(
  "add_solid",
  [
    "Add a 3D-looking solid: a top face pushed down by `height`, drawn as its top plus the sides that face the viewer.",
    "The faces share a `solid` id, so the emblem styles draw them as one body with one rim and sharp seams, the top lit, the left sides a little darker, the right sides darkest. Use it for isometric blocks, boards, steps, coins and cylinders instead of hand-drawn faces.",
    "Give one top: iso {cx, cy, width, depth, angle?, radius?} (an isometric rectangle centered on cx, cy; width runs down-right, depth down-left, at angle degrees below horizontal, default 30; radius rounds its corners), ellipse {cx,cy,rx,ry} (a cylinder or coin), or corners.",
    "Faces are shapes `<id>.top`, `<id>.side1`…; recolor them with color_shape, remove them all with remove_shape id. Drawing order is stacking order: add back solids first.",
  ].join(" "),
  Type.Object({
    id: Type.Optional(Type.String({ description: "Solid id; reusing one replaces that solid. Default: a new id." })),
    iso: Type.Optional(
      Type.Object({ cx: Type.Number(), cy: Type.Number(), width: Type.Number({ minimum: 0.1 }), depth: Type.Number({ minimum: 0.1 }), angle: Type.Optional(Type.Number({ minimum: 5, maximum: 60 })),
        radius: Type.Optional(
          Type.Union([Type.Number({ minimum: 0 }), Type.Array(Type.Number({ minimum: 0 }), { minItems: 4, maxItems: 4 })], {
            description: "Round the top's corners, in its own plane: one radius, or [back, right, front, left].",
          }),
        ),
      }),
    ),
    ellipse: Type.Optional(Type.Object({ cx: Type.Number(), cy: Type.Number(), rx: Type.Number(), ry: Type.Number() })),
    corners: Type.Optional(Type.Array(P, { minItems: 3 })),
    height: Type.Number({ minimum: 0.1, description: "How far the sides drop below the top, in mark units." }),
    color: Type.Optional(Type.String({ description: "Base #hex color; the faces are shaded from it. Default the mark color." })),
    shading: Type.Optional(Type.Number({ minimum: 0, maximum: 1, description: "How much darker the sides get, 0–1. Default 0.6." })),
    fill: Type.Optional(Type.Boolean({ description: "Refill all shapes with dots now. Default true." })),
  }),
  async (args, api, context) => {
    let top: Point[];
    if (args.iso) top = isoRect(args.iso.cx, args.iso.cy, args.iso.width, args.iso.depth, args.iso.angle, args.iso.radius);
else if (args.ellipse) top = ellipse(args.ellipse.cx, args.ellipse.cy, args.ellipse.rx, args.ellipse.ry);
    else if (args.corners) top = args.corners;
    else throw new Error("Give iso, ellipse or corners for the top.");
    if (args.color !== undefined && !isColor(args.color)) throw new Error("color must be a #hex color.");
    let id = args.id ?? "";
    const icon = await editIcon(api, context, (icon) => {
      if (!id) {
        let n = 1;
        while (icon.shapes.some((s) => s.solid === `b${n}` || s.id === `b${n}`)) n++;
        id = `b${n}`;
      }
      const faces = solidFaces(id, top, args.height, args.color ?? icon.colors.mark, icon.colors.accent, args.shading ?? 0.6);
      // Replace in place, so the solid keeps its place in the stacking order.
      const at = icon.shapes.findIndex((s) => s.solid === id);
      const rest = icon.shapes.filter((s) => s.solid !== id);
      const shapes = at < 0 ? [...rest, ...faces] : [...rest.slice(0, at), ...faces, ...rest.slice(at)];
      const next = { ...icon, shapes, angles: args.ellipse ? icon.angles : rememberAngles(icon, top) };
      return (args.fill ?? (icon.style !== "mosaic")) ? { ...next, dots: fillShapes(next, shapes) } : next;
    });
    const faces = icon.shapes.filter((s) => s.solid === id);
    return done(icon, `Solid ${id}: ${faces.map((f) => f.id).join(", ")}; top corners ${faces[0]!.corners.length > 8 ? `${faces[0]!.corners.length} points` : faces[0]!.corners.map((c) => `(${c.x}, ${c.y})`).join(" ")}.`);
  },
);

const removeShape = tool(
  "remove_shape",
  "Remove a shape by id (or every face of a solid by its solid id) and refill the remaining shapes (unless fill is false).",
  Type.Object({ id: Type.String(), fill: Type.Optional(Type.Boolean()) }),
  async (args, api, context) => {
    const icon = await editIcon(api, context, (icon) => {
      const gone = (s: Shape) => s.id === args.id || s.solid === args.id;
      if (!icon.shapes.some(gone)) throw new Error(`No shape ${args.id}.`);
      const shapes = icon.shapes.filter((s) => !gone(s));
      return { ...icon, shapes, dots: (args.fill ?? (icon.style !== "mosaic")) ? fillShapes(icon, shapes) : icon.dots };
    });
    return done(icon, `Removed shape ${args.id}.`);
  },
);

const fill = tool(
  "fill",
  "Refill the shapes with dots, row by row, edge to edge (replaces the mark's dots, including hand edits). For the small mark the shapes are scaled to its box.",
  Type.Object({ mark: WhichParam }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    const icon = await editIcon(api, context, (icon) => {
      const mark = markOf(icon, which);
      const shapes = which === "small" ? smallShapes(icon, mark.box) : icon.shapes;
      return withMark(icon, which, { ...mark, dots: keepColors(fillShapes(mark, shapes), mark.dots, mark.grid.pitch) });
    });
    return done(icon, "Filled.", which);
  },
);

const fitDotsTool = tool(
  "fit_dots",
  "Refill a dotted mark on a fixed grid, tapering dots along curves, cuts and overlapping colors. Front shapes get priority. Replaces dot edits. Use fill for straight rows or small marks.",
  Type.Object({}),
  async (_args, api, context) => {
    const icon = await editIcon(api, context, (icon) => {
      if (icon.style !== "dotted" || !icon.shapes.some((s) => s.op === "add")) throw new Error("Fit dots needs a dotted mark with outlines.");
      return { ...icon, dots: fitDots(icon, icon.shapes) };
    });
    return done(icon, "Fitted dots to outlines.");
  },
);

const startExample = tool(
  "start_example",
  "Start an editable example on a blank canvas in the current style. All four styles support orbit, cherry, boo, tempo, sundown and papillon. Mosaic also supports neon-disco, a round ball with a seven-color gradient on a midnight-purple field. Use set_mosaic to switch it between glass beads and flat tiles.",
  Type.Object({
    name: Type.Union(MOSAIC_NAMES.map((name) => Type.Literal(name))),
    multicolor: Type.Optional(Type.Boolean({ description: "Use the purple and gold Orbit variant only when requested. Available outside Mosaic." })),
  }),
  async (args, api, context) => {
    const icon = await editIcon(api, context, (icon) => {
      if (icon.shapes.length || icon.dots.length || icon.small) throw new Error("Start an example on an empty canvas.");
      if (args.multicolor && (args.name !== "orbit" || icon.style === "mosaic")) {
        throw new Error("The multicolor preset is for Orbit outside Mosaic. Use color_shape for other subjects.");
      }
      const example = args.multicolor ? orbitExample(icon.style) : styleExample(args.name, icon.style);
      if (icon.name !== "Untitled") example.name = icon.name;
      return { ...example, stylePicked: icon.stylePicked };
    });
    if (icon.style === "mosaic") return text(iconReport(icon, false));
    return done(icon, `Loaded ${args.name} in ${icon.style}. Keep the fitted dots with fill: false on shape edits.`);
  },
);

const addDots = tool(
  "add_dots",
  "Add dots by hand (they replace dots they land on). r defaults to half the mark's dot size; snap puts each on the nearest grid point. Prefer shapes and lines: hand-placed diagonals come out wobbly.",
  Type.Object({
    dots: Type.Array(Type.Object({ x: Type.Number(), y: Type.Number(), r: Type.Optional(Type.Number()), color: Type.Optional(Type.String()) }), { minItems: 1 }),
    snap: Type.Optional(Type.Boolean()),
    mark: WhichParam,
  }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    const icon = await editIcon(api, context, (icon) => {
      const mark = markOf(icon, which);
      const dots = args.dots.map((d) => {
        const at = args.snap ? snapToGrid(mark.grid, d) : { x: round(d.x), y: round(d.y) };
        if (d.color !== undefined && !isColor(d.color)) throw new Error(`${d.color} is not a #hex color.`);
        return { ...at, r: round(d.r ?? mark.dot / 2), ...(d.color && { color: d.color }) };
      });
      return withMark(icon, which, { ...mark, dots: layDots(mark.dots, dots, mark.grid.pitch * 0.5) });
    });
    return done(icon, `Added ${args.dots.length} dots.`, which);
  },
);

const Selection = {
  all: Type.Optional(Type.Boolean({ description: "Every dot." })),
  indices: Type.Optional(Type.Array(Type.Integer({ minimum: 0 }), { description: "Dot indices from get_icon." })),
  rect: Type.Optional(
    Type.Object({ left: Type.Number(), top: Type.Number(), right: Type.Number(), bottom: Type.Number() }, { description: "Dots whose centers are inside." }),
  ),
  near: Type.Optional(Type.Object({ x: Type.Number(), y: Type.Number(), radius: Type.Number() })),
  ring: Type.Optional(
    Type.Object(
      { x: Type.Number(), y: Type.Number(), from: Type.Number({ minimum: 0 }), to: Type.Number({ minimum: 0 }) },
      { description: "Dots whose centers are between from and to away from (x, y): a disc when from is 0, else a ring." },
    ),
  ),
  shape: Type.Optional(Type.String({ description: "Dots whose centers are inside this shape (its id)." })),
};

type Selecting = {
  all?: boolean;
  indices?: number[];
  rect?: { left: number; top: number; right: number; bottom: number };
  near?: { x: number; y: number; radius: number };
  ring?: { x: number; y: number; from: number; to: number };
  shape?: string;
};

/** Even-odd point-in-polygon. */
function inside(corners: readonly Point[], { x, y }: Point): boolean {
  let hit = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const a = corners[i]!, b = corners[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function selected(mark: Mark, args: Selecting, shapes: readonly Shape[] = []): Set<number> {
  const picks = new Set<number>(args.all ? mark.dots.map((_, i) => i) : (args.indices ?? []));
  const shape = args.shape === undefined ? undefined : shapes.find((s) => s.id === args.shape);
  if (args.shape !== undefined && !shape) throw new Error(`No shape "${args.shape}".`);
  mark.dots.forEach((d, index) => {
    const { rect, near, ring } = args;
    if (rect && d.x >= rect.left && d.x <= rect.right && d.y >= rect.top && d.y <= rect.bottom) picks.add(index);
    if (near && Math.hypot(d.x - near.x, d.y - near.y) <= near.radius) picks.add(index);
    if (ring) {
      const distance = Math.hypot(d.x - ring.x, d.y - ring.y);
      if (distance >= ring.from && distance <= ring.to) picks.add(index);
    }
    if (shape && inside(shape.corners, d)) picks.add(index);
  });
  for (const index of picks) if (index >= mark.dots.length) throw new Error(`No dot #${index}.`);
  return picks;
}

const removeDots = tool(
  "remove_dots",
  "Remove dots: all of them, by index (from get_icon with dots: true), inside a rectangle, near a point, in a ring, or inside a shape.",
  Type.Object({ ...Selection, mark: WhichParam }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    let count = 0;
    const icon = await editIcon(api, context, (icon) => {
      const mark = markOf(icon, which);
      const picks = selected(mark, args, shapesOf(icon, which));
      count = picks.size;
      return withMark(icon, which, { ...mark, dots: mark.dots.filter((_, i) => !picks.has(i)) });
    });
    return done(icon, `Removed ${count} dots. Indices of the remaining dots changed.`, which);
  },
);

const editDots = tool(
  "edit_dots",
  "Move and/or resize selected dots: dx/dy shift them (snap puts them on the grid after), r sets their radius, scale multiplies it. Use it to taper points (smaller dots toward a tip; skill section Points). Do it after the last fill: refills reset sizes.",
  Type.Object({
    ...Selection,
    dx: Type.Optional(Type.Number()),
    dy: Type.Optional(Type.Number()),
    r: Type.Optional(Type.Number({ minimum: 0.05 })),
    scale: Type.Optional(Type.Number({ minimum: 0.05 })),
    snap: Type.Optional(Type.Boolean()),
    mark: WhichParam,
  }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    let count = 0;
    const icon = await editIcon(api, context, (icon) => {
      const mark = markOf(icon, which);
      const picks = selected(mark, args, shapesOf(icon, which));
      count = picks.size;
      const dots = mark.dots.map((d, i) => {
        if (!picks.has(i)) return d;
        let at: Point = { x: d.x + (args.dx ?? 0), y: d.y + (args.dy ?? 0) };
        if (args.snap) at = snapToGrid(mark.grid, at);
        return { ...d, x: round(at.x), y: round(at.y), r: round(args.r ?? d.r * (args.scale ?? 1)) };
      });
      return withMark(icon, which, { ...mark, dots });
    });
    return done(icon, `Edited ${count} dots.`, which);
  },
);

const paintDots = tool(
  "paint_dots",
  "Give selected dots their own color, e.g. a teal center disc in a pink ring: select with ring (a disc when from is 0), shape, rect, near, indices or all. color null returns them to the mark color. The finish still applies to every color. Refilling or make_small keeps each dot's color from the nearest painted dot.",
  Type.Object({ ...Selection, color: Type.Union([Type.String(), Type.Null()]), mark: WhichParam }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    if (args.color !== null && !isColor(args.color)) throw new Error(`${args.color} is not a #hex color.`);
    let count = 0;
    const icon = await editIcon(api, context, (icon) => {
      const mark = markOf(icon, which);
      const picks = selected(mark, args, shapesOf(icon, which));
      count = picks.size;
      const dots = mark.dots.map((d, i) => {
        if (!picks.has(i)) return d;
        const { color: _, ...plain } = d;
        return args.color === null ? plain : { ...plain, color: args.color };
      });
      return withMark(icon, which, { ...mark, dots });
    });
    if (count === 0) throw new Error("No dots matched the selection.");
    return done(icon, `Painted ${count} dots ${args.color ?? "the mark color"}.\n${dotColors(icon)}`, which);
  },
);

const addLine = tool(
  "add_line",
  "Lay a line of dots from a point at an angle (degrees: 0 right, 90 up). Steep lines put one dot on every grid row they cross; others space dots by the pitch. The angle snaps to a known edge angle within snap_within degrees (default 5; 0 disables). Replaces dots it lands on.",
  Type.Object({
    from: P,
    angle: Type.Number(),
    length: Type.Number({ minimum: 0 }),
    r: Type.Optional(Type.Number()),
    snap_within: Type.Optional(Type.Number({ minimum: 0 })),
    mark: WhichParam,
  }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    let used = args.angle;
    const icon = await editIcon(api, context, (icon) => {
      const mark = markOf(icon, which);
      const reach = args.snap_within ?? 5;
      const slantAngle = mark.grid.slant ? round((Math.atan2(mark.grid.pitch, -mark.grid.slant) * 180) / Math.PI, 2) : 90;
      const known = [...icon.angles, slantAngle, 0, 45, 90, 135];
      const closest = known.sort((a, b) => angleGap(a, args.angle) - angleGap(b, args.angle))[0]!;
      if (reach > 0 && angleGap(closest, args.angle) <= reach) {
        // Known angles are undirected; keep the direction the caller asked for.
        const turn = (a: number) => Math.abs(((a - args.angle + 540) % 360) - 180);
        used = turn(closest) <= turn(closest + 180) ? closest : closest + 180;
      }
      const way = direction(used);
      const end = { x: args.from.x + way.x * args.length, y: args.from.y + way.y * args.length };
      const dots = lineDots(mark, args.from, end, args.r ?? mark.dot / 2);
      return withMark(icon, which, { ...mark, dots: layDots(mark.dots, dots, mark.grid.pitch * 0.5) });
    });
    return done(icon, `Line at ${round(used, 2)}°.`, which);
  },
);

const mirror = tool(
  "mirror",
  "Mirror the mark (dots and shapes). axis x mirrors left↔right, y top↔bottom. mode flip mirrors everything; symmetric keeps the left (or top) half and mirrors it onto the other half.",
  Type.Object({
    axis: Type.Union([Type.Literal("x"), Type.Literal("y")]),
    mode: Type.Optional(Type.Union([Type.Literal("flip"), Type.Literal("symmetric")])),
    mark: WhichParam,
  }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    const icon = await editIcon(api, context, (icon) => {
      const mark = markOf(icon, which);
      const { box } = mark;
      const flip = <T extends Point>(p: T): T => ({ ...p, ...mirrorPoint(box, args.axis, p) });
      const key = args.axis;
      let dots = mark.dots.map(flip);
      if (args.mode === "symmetric") {
        const half = mark.dots.filter((d) => d[key] <= box / 2 + 0.01);
        const copies = half.filter((d) => Math.abs(d[key] - box / 2) > 0.3).map(flip);
        dots = [...half, ...copies];
      }
      let next = withMark(icon, which, { ...mark, dots });
      if (which === "full" && args.mode !== "symmetric")
        next = { ...next, shapes: icon.shapes.map((s) => ({ ...s, corners: s.corners.map(flip).reverse() })), angles: icon.angles.map((a) => round((180 - a) % 180, 2)) };
      return next;
    });
    return done(icon, "Mirrored.", which);
  },
);

const center = tool(
  "center",
  "Center the mark's dots (and shapes and grid with them) in the box. fit scales the mark so its longest side is that share of the box (e.g. 0.92).",
  Type.Object({ fit: Type.Optional(Type.Number({ minimum: 0.2, maximum: 1 })), mark: WhichParam }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    const icon = await editIcon(api, context, (icon) => {
      if (which === "small") return withMark(icon, "small", centerMark(markOf(icon, "small"), args.fit));
      return centerMark(icon, args.fit);
    });
    return done(icon, "Centered.", which);
  },
);

const traceArtwork = tool(
  "trace_artwork",
  "Turn SVG artwork (any shapes, paths or text drawn in a viewBox covering the mark's box, e.g. viewBox=\"0 0 32 32\") into grid dots: one dot per grid point, sized by how much of its cell the artwork covers. Good for round or organic shapes; for straight-edged marks prefer set_shape.",
  Type.Object({ svg: Type.String(), mark: WhichParam }),
  async (args, api, context) => {
    const which = args.mark ?? "full";
    if (!/<svg[\s>]/.test(args.svg)) throw new Error("svg must be an SVG document.");
    const side = 512;
    const { data } = svgPixels(args.svg, side);
    const alpha = new Uint8Array(side * side);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3] as number;
    const icon = await editIcon(api, context, (icon) => {
      const mark = markOf(icon, which);
      return withMark(icon, which, { ...mark, dots: traceCoverage(alpha, side, mark) });
    });
    return done(icon, "Traced the artwork.", which);
  },
);

const makeSmall = tool(
  "make_small",
  "Build the simplified mark for small sizes (rule 5): the same outlines and angles scaled into a smaller box, filled with the same pitch, so it has fewer, larger dots (pass dot 2.5 to keep them solid at 16 px). Default box: 0.8 × the full box. below: the mark size in px under which it is used (default 24). remove: true deletes the small mark.",
  Type.Object({
    box: Type.Optional(Type.Number({ minimum: 6 })),
    pitch: Type.Optional(Type.Number({ minimum: 0.5 })),
    dot: Type.Optional(Type.Number({ minimum: 0.2 })),
    below: Type.Optional(Type.Number({ minimum: 8, maximum: 128 })),
    remove: Type.Optional(Type.Boolean()),
  }),
  async (args, api, context) => {
    const icon = await editIcon(api, context, (icon) => {
      if (args.remove) return { ...icon, small: null };
      if (!icon.shapes.length) throw new Error("make_small rebuilds from the shapes; define them with set_shape first, or edit the small mark by hand with mark: 'small'.");
      const box = args.box ?? round(icon.box * 0.8125, 2);
      const pitch = args.pitch ?? icon.grid.pitch;
      const grid = gridForBox({ ...icon.grid, pitch, slant: round((icon.grid.slant * pitch) / icon.grid.pitch) }, icon.shapes, icon.box, box, icon.dot);
      const small = { box, grid, dot: args.dot ?? icon.dot, dots: [] as Mark["dots"] };
      const scale = icon.box / box;
      const fromFull = icon.dots.map((d) => ({ ...d, x: box / 2 + (d.x - icon.box / 2) / scale, y: box / 2 + (d.y - icon.box / 2) / scale }));
      small.dots = keepColors(fillShapes(small, smallShapes(icon, box)), fromFull, Infinity);
      return { ...icon, small, smallBelow: args.below ?? icon.smallBelow };
    });
    return args.remove ? text("Removed the small mark.") : done(icon, "Small mark built.", "small");
  },
);

const setColors = tool(
  "set_colors",
  "Set colors as #hex. mark: the mark's color. accent: highlight for gradient and glass finishes and the tile's corner dots. menubar: the colored menu bar variant (templates are always black/white).",
  Type.Object({ mark: Type.Optional(Type.String()), accent: Type.Optional(Type.String()), menubar: Type.Optional(Type.String()) }),
  async (args, api, context) => {
    for (const [key, value] of Object.entries(args)) if (value !== undefined && !isColor(value)) throw new Error(`${key}: ${value} is not a #hex color.`);
    const icon = await editIcon(api, context, (icon) => ({ ...icon, colors: { ...icon.colors, ...args } }));
    return text(`Colors: mark ${icon.colors.mark}, accent ${icon.colors.accent}, menu bar ${icon.colors.menubar}.`);
  },
);

const setFinish = tool(
  "set_finish",
  `Set how the mark is painted on the tile and in color previews: ${FINISHES.join(", ")}. glass: each dot a small glass bead with a pale highlight; gradient: accent at the top fading to the mark color; glow: a soft halo; fade/halftone: dots fade or shrink toward the bottom right. Menu bar templates are always flat.`,
  Type.Object({ finish: Type.Union(FINISHES.map((f) => Type.Literal(f))) }),
  async (args, api, context) => {
    const icon = await editIcon(api, context, (icon) => ({ ...icon, finish: args.finish }));
    const style = styleOf(icon);
    const note = style.finishes.includes(args.finish) ? "" : ` The ${style.id} style doesn't use it; its finishes: ${style.finishes.join(", ")}.`;
    return text(`Finish: ${args.finish}.${note}`);
  },
);

const setTile = tool(
  "set_tile",
  `Set the app icon tile behind the mark. shape: ${TILE_SHAPES.join(", ")} (squircle = Apple-like continuous corners; exports pick the right shape per platform anyway). from/to: background gradient colors (top-left → bottom-right). glow: a warm light behind the mark (#hex or null). rim: thin light edge. corner_dots: keep on for all styles unless a plain tile is requested, fills the edges and fades toward the center (it recedes at small sizes). scale: share of the tile the mark's box takes (0.3–0.95).`,
  Type.Object({
    shape: Type.Optional(Type.Union(TILE_SHAPES.map((s) => Type.Literal(s)))),
    from: Type.Optional(Type.String()),
    to: Type.Optional(Type.String()),
    glow: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    rim: Type.Optional(Type.Boolean()),
    corner_dots: Type.Optional(Type.Boolean()),
    scale: Type.Optional(Type.Number({ minimum: 0.3, maximum: 0.95 })),
  }),
  async (args, api, context) => {
    for (const key of ["from", "to", "glow"] as const) {
      const value = args[key];
      if (typeof value === "string" && !isColor(value)) throw new Error(`${key}: ${value} is not a #hex color.`);
    }
    const icon = await editIcon(api, context, (icon) => ({
      ...icon,
      tile: {
        ...icon.tile,
        ...(args.shape !== undefined && { shape: args.shape }),
        ...(args.from !== undefined && { from: args.from }),
        ...(args.to !== undefined && { to: args.to }),
        ...(args.glow !== undefined && { glow: args.glow }),
        ...(args.rim !== undefined && { rim: args.rim }),
        ...(args.corner_dots !== undefined && { cornerDots: args.corner_dots }),
        ...(args.scale !== undefined && { scale: args.scale }),
      },
    }));
    const t = icon.tile;
    return text(`Tile: ${t.shape}, ${t.from} → ${t.to}, glow ${t.glow ?? "none"}, rim ${t.rim}, corner dots ${t.cornerDots}, mark scale ${t.scale}.`);
  },
);

const setMosaic = tool(
  "set_mosaic",
  "Tune the Mosaic surface, grid, glyphs and gradient. Surface glass draws round reflective beads by default. Surface tiles draws flat tesserae with a mostly square subject and sparse paper dots. The same outline and palette work on either surface. A gradient fills outlines or dots that have no explicit color. Its from/to points use the same mark units as set_shape.",
  Type.Object({
    surface: Type.Optional(Type.Union(MOSAIC_SURFACES.map((name) => Type.Literal(name)))),
    cells: Type.Optional(Type.Integer({ minimum: 12, maximum: 96, description: "Cells across the entire tile, default 48. Small exports simplify automatically." })),
    glyphs: Type.Optional(Type.Union(GLYPHS.map((name) => Type.Literal(name)))),
    gradient: Type.Optional(Type.Union([
      Type.Object({
        from: P,
        to: P,
        colors: Type.Array(Type.String(), { minItems: 2, maxItems: 8, description: "Evenly spaced #hex colors from the first point to the last." }),
      }),
      Type.Null({ description: "Clear the gradient and use the mark color again." }),
    ])),
  }),
  async (args, api, context) => {
    const { gradient, ...settings } = args;
    if (gradient) {
      if (!gradient.colors.every(isColor)) throw new Error("Mosaic gradient colors must be #hex colors.");
      const length = Math.hypot(gradient.to.x - gradient.from.x, gradient.to.y - gradient.from.y);
      if (!Number.isFinite(length ** 2) || length ** 2 === 0) throw new Error("Mosaic gradient endpoints must define a finite, nonzero line.");
    }
    const icon = await editIcon(api, context, (icon) => {
      if (icon.style !== "mosaic") throw new Error("Choose Mosaic with set_style first.");
      const mosaic = { ...icon.mosaic, ...settings };
      if (gradient === null) delete mosaic.gradient;
      else if (gradient) mosaic.gradient = gradient;
      return { ...icon, mosaic };
    });
    return done(icon, "Updated Mosaic.");
  },
);

const setEmblem = tool(
  "set_emblem",
  "Settings of the emblem style (lengths in mark units of the full box). radius: corner rounding, the shapes grow this much with round corners. rim: width of the light rim around the body (0 for none); edge: its #hex color, lightening toward the accent at the top left. shadow: drop shadow strength 0–1. texture: spacing of the fine dot texture inside the body (0 for none; about 0.6 on a 32 box); texture_dot: dot diameter as a share of that spacing. texture_alpha: 2–6 alpha stops (0–1) spread evenly across the mark along texture_angle (degrees: 0 right, 90 up, -45 toward the bottom right), e.g. [1, 0.3] fades away from the light, [1, 0.35, 0.9, 0.3] makes bands. texture_shrink: how much the dots shrink along the same direction (0 one size, 1 strong). texture_light: how much the texture's alpha follows the edges' light (0–1): brighter inside edges facing the light, dimmer inside edges facing away. The body is painted in the mark color (or each shape's own color, see color_shape), the texture in the accent.",
  Type.Object({
    radius: Type.Optional(Type.Number({ minimum: 0, maximum: 4 })),
    rim: Type.Optional(Type.Number({ minimum: 0, maximum: 4 })),
    edge: Type.Optional(Type.String()),
    shadow: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
    texture: Type.Optional(Type.Number({ minimum: 0, maximum: 4 })),
    texture_dot: Type.Optional(Type.Number({ minimum: 0.1, maximum: 1 })),
    texture_alpha: Type.Optional(Type.Array(Type.Number({ minimum: 0, maximum: 1 }), { minItems: 2, maxItems: 6 })),
    texture_angle: Type.Optional(Type.Number()),
    texture_shrink: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
    texture_light: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
  }),
  async (args, api, context) => {
    if (args.edge !== undefined && !isColor(args.edge)) throw new Error(`edge: ${args.edge} is not a #hex color.`);
    const icon = await editIcon(api, context, (icon) => {
      const { texture_dot, texture_alpha, texture_angle, texture_shrink, texture_light, ...rest } = args;
      const renamed = { textureDot: texture_dot, textureAlpha: texture_alpha, textureAngle: texture_angle, textureShrink: texture_shrink, textureLight: texture_light };
      const changes = Object.fromEntries(Object.entries({ ...rest, ...renamed }).filter(([, v]) => v !== undefined));
      // Only what was set: the rest keeps following the style's preset, so switching emblem styles still changes it.
      return { ...icon, emblem: { ...icon.emblem, ...changes } };
    });
    return text(`${emblemLine(icon)}${isEmblem(icon.style) ? "" : "\nNote: the icon's style is not an emblem style; set_style to see these."}`);
  },
);

const rename = tool(
  "rename",
  "Name the icon (shown in the library and used for export file names). Name it as soon as you know what it is.",
  Type.Object({ name: Type.String({ minLength: 1, maxLength: 60 }) }),
  async (args, api, context) => {
    await editIcon(api, context, (icon) => ({ ...icon, name: args.name.trim() }));
    return text(`Named "${args.name.trim()}".`);
  },
);

const setStyle = tool(
  "set_style",
  `Choose the icon's style: ${Object.values(STYLES).map((s) => `${s.id} (${s.summary})`).join("; ")}. Read the style's skill before designing in it.`,
  Type.Object({ style: Type.Union(Object.keys(STYLES).map((s) => Type.Literal(s))) }),
  async (args, api, context) => {
    await editIcon(api, context, (icon) => {
      if (args.style === "mosaic" && icon.style !== "mosaic" && !hasMark(icon) && !icon.shapes.length && !icon.small) {
        const base = blankIcon();
        const defaults = blankIcon(icon.name, "mosaic");
        // Preserve user customization when the model chooses the style after setting colors.
        return { ...icon, style: args.style, finish: "flat",
          colors: icon.colors.mark === base.colors.mark ? { ...icon.colors, mark: defaults.colors.mark } : icon.colors,
          tile: Object.keys(base.tile).every((key) => icon.tile[key as keyof Icon["tile"]] === base.tile[key as keyof Icon["tile"]]) ? defaults.tile : icon.tile };
      }
      const dots = args.style === "dotted" && !icon.dots.length && icon.shapes.length ? fillShapes(icon, icon.shapes) : icon.dots;
      return { ...icon, style: args.style, dots };
    });
    return text(`Style: ${args.style}. Skill: ${STYLES[args.style]!.skill}.`);
  },
);

const undo = tool("undo", "Undo the last change to the icon.", Type.Object({}), async (_args, api, context) => {
  const icon = await api.commit(async (tx) => {
    const doc = await tx.doc(IconDoc, api.conversationId);
    const past = plain(doc.past);
    const previous = past.pop();
    if (!previous) throw new Error("Nothing to undo.");
    doc.past = past;
    doc.icon = previous;
    const library = await tx.doc(LibraryDoc);
    updateLibraryItem(library.items, Number(api.conversationId), previous.name);
    return previous;
  }, context);
  return done(icon, "Undone.");
});

const preview = tool(
  "preview",
  `Look at the icon as PNGs. kinds: menubar (the glyph at true pixels for 16 and 18 pt at 1x and 2x: black template on a light bar, white on a dark bar, and the colored variant), tile (the app icon at 16–256 px on light and dark), construction (the mark large with grid points and outlines). Default: those three. Request detail for the finished icon at 512 px without construction guides. Use it after every meaningful change and judge legibility at the smallest sizes.`,
  Type.Object({
    kinds: Type.Optional(Type.Array(Type.Union(PREVIEW_KINDS.map((k) => Type.Literal(k))), { minItems: 1 })),
    points: Type.Optional(Type.Array(Type.Integer({ minimum: 8, maximum: 64 }), { description: "Menu bar sizes in pt. Default [16, 18].", maxItems: 4 })),
  }),
  async (args, api, context) => {
    const icon = await readIcon(api, context);
    if (!hasMark(icon)) return text("The icon is empty: no dots or shapes yet.");
    const previews = renderPreviews(icon, args.kinds ?? DEFAULT_PREVIEWS, args.points);
    return {
      output: previews.flatMap((p) => [
        { type: "text" as const, text: p.caption },
        { type: "image" as const, data: Buffer.from(p.png).toString("base64"), mimeType: "image/png" },
      ]),
      details: { previews: previews.map((p) => ({ kind: p.kind, caption: p.caption })) },
    };
  },
  "safe",
);

export type ExportTarget = { dir: string };
export const exportTarget: ExportTarget = { dir: "" };

const exportIcon = tool(
  "export",
  "Build the export zip (macOS .icns, Windows .ico, iOS, Android adaptive, PWA/maskable, favicons, menu bar templates, source SVG and JSON). The user can also press the export button.",
  Type.Object({}),
  async (_args, api, context) => {
    const icon = await readIcon(api, context);
    if (!hasMark(icon)) throw new Error("The icon is empty: no dots or shapes yet.");
    const { name, zip } = await exportZipAsync(icon);
    const dir = join(exportTarget.dir, String(api.conversationId));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, name), zip);
    return {
      ...text(`Exported ${name} (${Math.round(zip.length / 1024)} KB). The user can download it with the export button.`),
      details: { download: `/api/icons/${api.conversationId}/export.zip` },
    };
  },
  "safe",
);

const readSkillTool = tool(
  "read_skill",
  "Read a skill: design rules and platform requirements. Read the style's skill before designing and platform-icons before exporting for a specific platform.",
  Type.Object({ name: Type.String() }),
  async (args) => text(await readSkill(args.name)),
  "safe",
);

const PREAMBLE = `You are anyicon: you design app icons with the user by chatting. Each conversation is one icon. You hold every control through your tools; the user sees a live preview next to the chat and has an export button.

How to work:
- Ask at most one short question when the request is truly ambiguous; otherwise start designing.
- Style: if the user picked one when starting (get_icon says so), keep it unless they ask for another. Otherwise choose the style that fits the request with set_style before designing. Switch styles whenever the user asks.
- Read the skill of the icon's style before the first design step (read_skill), and follow its rules.
- Keep background dots on unless the user asks for a plain tile. In Mosaic this setting continues the grid across the paper (read mosaic-icons). For other styles read app-tile.
- Mosaic: use set_shape for the silhouette and set_mosaic for the surface, grid density, glyphs, and editable color gradient. Surface glass gives reflective beads and surface tiles gives flat tesserae. For a round mark, start with one ellipse with equal radii. Use start_example with name neon-disco for a round multicolor ball in either surface.
- When shapes overlap, inspect both joins with preview kinds ["detail"]. A foreground edge must run uninterrupted across the shape behind it. In Dots, use fit_dots for curved boundaries and seams before hand edits. Preserve custom dots in examples. Leave the regular interior spacing open.
- On a blank canvas, start_example offers six editable subjects in every style. Use the multicolor option only for a requested purple and gold Orbit outside Mosaic.
- Build marks from straight-edged outlines (set_shape) with measured edge angles. In the dotted style the fill then places the dots and hand edits come after; in the emblem style the outlines are the mark.
- Volume (isometric blocks, boards, coins, cylinders): add_solid, never faces drawn as separate shapes; they each get their own rim and fall apart into flat tiles.
- After each meaningful change, call preview and look: judge the silhouette, the smallest sizes in real pixels, and both light and dark menu bars. Fix what you see before you report.
- Name the icon early (rename).
- Default to one base color for the whole mark (set_colors). Use shading, texture and negative space for detail. Add distinct hues with set_mosaic, color_shape or paint_dots when the user requests them or supplies a multicolor reference. Preserve existing colors on edits.
- Images the user attaches are references (a sketch, a logo, a screenshot, a mood): take shape, proportions and colors from them, rebuild the mark with your tools, and compare your previews against them.
- Before telling the user something can't be done, check your tools again. If it truly can't, do the closest thing and say what's missing.
- Keep replies short: what you changed and what you saw. Don't dump coordinates unless asked.`;

export const iconExtension = defineExtension({
  name: "anyicon",
  sections: [
    section("preamble", () => PREAMBLE, { tag: false }),
    section("styles", () => Object.values(STYLES).map((s) => `- ${s.id}: ${s.summary} (skill: ${s.skill})`).join("\n")),
    section("skills", () => skillsPrompt()),
  ],
  tools: [
    getIcon,
    setStyle,
    setGrid,
    setShape,
    addSolid,
    colorShape,
    removeShape,
    fill,
    fitDotsTool,
    startExample,
    addDots,
    removeDots,
    editDots,
    paintDots,
    addLine,
    mirror,
    center,
    traceArtwork,
    makeSmall,
    setColors,
    setFinish,
    setTile,
    setEmblem,
    setMosaic,
    rename,
    undo,
    preview,
    exportIcon,
    readSkillTool,
  ],
});

export { styleOf };
