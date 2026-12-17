/** A single screen of glyphs. The subject and the paper share the same cell centers. */
import { crossings, round } from "../geometry";
import type { Icon, Mark, Mosaic } from "../model";
import type { MarkPaint, Style } from "./index";

export const mosaicOf = (icon: Icon): Mosaic => ({ cells: 48, glyphs: "mixed", ...icon.mosaic });

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const hash = (x: number, y: number) => {
  const v = Math.sin((x + 3) * 42.717 + (y + 11) * 85.093 + 4.29) * 41753;
  return v - Math.floor(v);
};

// Sample five scanlines per row. Later shapes replace earlier tones locally. Cuts clear every layer.
function sample(mark: Mark, icon: Icon, paint: MarkPaint, n: number, start: number, step: number) {
  const side = n * 5;
  const field = new Uint32Array(side * side);
  const layers = icon.shapes.filter((s) => s.op === "add" && !(paint.uniform && s.mono === "hide"));
  const shapes = [...layers, ...icon.shapes.filter((s) => s.op === "cut")];
  const slot = (x: number) => Math.max(0, Math.min(side, Math.ceil(((x - start) * 5) / step - 0.5)));
  const span = (row: number, left: number, right: number, value: number) =>
    field.fill(value, row * side + slot(left), row * side + slot(right));
  if (icon.shapes.length) {
    shapes.forEach((shape, i) => {
      const hole = shape.op === "cut" || (paint.uniform && shape.mono === "hole");
      const value = hole ? 0 : i + 1;
      const corners = shape.corners;
      const top = slot(Math.min(...corners.map((p) => p.y))),
        bottom = slot(Math.max(...corners.map((p) => p.y)));
      // Clear a one-cell margin in the previous layers before drawing a separated foreground piece.
      if (paint.uniform && shape.mono === "gap") {
        for (let row = top; row < bottom; row++) {
          const edges = crossings(corners, start + ((row + 0.5) * step) / 5);
          for (let j = 1; j < edges.length; j += 2)
            for (let y = Math.max(0, row - 5); y <= Math.min(side - 1, row + 5); y++) span(y, edges[j - 1]! - step, edges[j]! + step, 0);
        }
      }
      for (let row = top; row < bottom; row++) {
        const edges = crossings(corners, start + ((row + 0.5) * step) / 5);
        for (let j = 1; j < edges.length; j += 2) span(row, edges[j - 1]!, edges[j]!, value);
      }
    });
  } else {
    // Hand-drawn or traced marks can have dots without construction outlines.
    for (const [i, dot] of mark.dots.entries()) {
      for (let row = slot(dot.y - dot.r); row < slot(dot.y + dot.r); row++) {
        const dy = start + ((row + 0.5) * step) / 5 - dot.y;
        const dx = Math.sqrt(Math.max(0, dot.r ** 2 - dy ** 2));
        span(row, dot.x - dx, dot.x + dx, i + 1);
      }
    }
  }
  return { field, layers };
}

function glyph(form: string, x: number, y: number, size: number) {
  const r = round(size / 2);
  const left = round(x - r),
    top = round(y - r),
    d = round(2 * r);
  if (form === "dots") return `M${left} ${round(y)}a${r} ${r} 0 1 0 ${d} 0a${r} ${r} 0 1 0 ${-d} 0Z`;
  if (form === "squares") return `M${left} ${top}h${d}v${d}h${-d}Z`;
  const poly = (coords: number[]) => "M" + coords.map((v, i) => round((i % 2 ? y : x) + v * r)).join(" ") + "Z";
  if (form === "plus")
    return poly([
      -0.36, -1, 0.36, -1, 0.36, -0.36, 1, -0.36, 1, 0.36, 0.36, 0.36, 0.36, 1, -0.36, 1, -0.36, 0.36, -1, 0.36, -1, -0.36, -0.36, -0.36,
    ]);
  if (form === "triangle") return poly([-1, 1, 0, -1, 1, 1]);
  return poly([0, -1, 1, -0.5, 0, 1, -1, 0.5]);
}

function chooseGlyph(tone: number, rand: number, mode: Mosaic["glyphs"], small: boolean) {
  if (small) return tone > 0.26 ? "squares" : "dots";
  if (tone < 0.08) return "dots";
  if (mode === "glyphs") {
    if (tone < 0.24) return "strokes";
    if (tone < 0.44) return "triangle";
    if (tone < 0.62) return "plus";
    return tone < 0.82 ? "dots" : "squares";
  }
  if (mode !== "mixed") return mode;
  if (tone > 0.78) return "squares";
  if (tone > 0.52) return rand < 0.44 ? "dots" : "squares";
  if (rand < 0.27) return "strokes";
  if (rand < 0.51) return "plus";
  return rand < 0.77 ? "triangle" : "dots";
}

function renderMark(mark: Mark, paint: MarkPaint, icon: Icon) {
  const { cells, glyphs } = mosaicOf(icon);
  const scale = paint.tileScale ?? 1;
  const pixels = (paint.pixels ?? Infinity) / scale;
  const small = pixels <= 64;
  // Prefer whole-pixel pitch at favicon and template sizes.
  const n = Math.min(cells, small ? Math.min(32, Math.max(12, Math.round(pixels))) : pixels < 128 ? 32 : Infinity);
  const step = mark.box / (scale * n),
    start = (mark.box - n * step) / 2;
  const { field, layers } = sample(mark, icon, paint, n, start, step);
  const paths = new Map<string, string[]>();
  const background = paint.tileScale !== undefined && !paint.uniform && icon.tile.cornerDots;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let tone = 0,
        ink = paint.color,
        nearest = Infinity;
      for (let a = 0; a < 5; a++)
        for (let b = 0; b < 5; b++) {
          const index = field[(j * 5 + a) * 5 * n + i * 5 + b]!;
          if (!index) continue;
          const layer = layers[index - 1];
          const t = layer?.tone ?? 1;
          tone += t / 25;
          const distance = (a - 2) ** 2 + (b - 2) ** 2;
          if (!paint.uniform && t > 0 && distance < nearest) {
            ink = (layer ?? mark.dots[index - 1])?.color ?? paint.color;
            nearest = distance;
          }
        }
      if (!background && tone < 0.04) continue;
      const rand = hash(i, j);
      const v = clamp((tone + (rand - 0.5) * 0.11 * (tone > 0 ? 1 : 0.15)) * (small ? 1.45 : 1));
      const size = step * (small ? 0.09 + 0.91 * Math.sqrt(v) : glyphs === "glyphs" && v >= 0.08 ? 0.88 : 0.165 + 0.81 * v ** 0.7);
      const form = chooseGlyph(v, rand, glyphs, small);
      let group = paths.get(ink);
      if (!group) {
        group = [];
        paths.set(ink, group);
      }
      group.push(glyph(form, start + (i + 0.5) * step, start + (j + 0.5) * step, size));
    }
  }
  return { defs: "", body: [...paths].map(([color, d]) => `<path fill="${color}" d="${d.join("")}"/>`).join("") };
}

export const mosaic: Style = {
  id: "mosaic",
  name: "Mosaic",
  skill: "mosaic-icons",
  finishes: ["flat"],
  summary: "A full grid of tiny geometric glyphs. Vary their size and shape to draw a silhouette, highlights and shadows in one ink.",
  renderMark,
};
