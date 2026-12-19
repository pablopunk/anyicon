/** The mark and the paper share a single grid. */
import { crossings, round } from "../geometry";
import type { Icon, Mark, Mosaic } from "../model";
import type { MarkPaint, MarkSvg, Style } from "./index";

export const mosaicOf = (icon: Icon): Mosaic => ({ cells: 48, glyphs: "mixed", surface: "glass", ...icon.mosaic });

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const hash = (x: number, y: number) => {
  const v = Math.sin((x + 3) * 42.717 + (y + 11) * 85.093 + 4.29) * 41753;
  return v - Math.floor(v);
};

type Grid = { n: number; start: number; step: number };

// Sample five scanlines per row. Later shapes replace earlier tones locally. Cuts clear every layer.
function sample(mark: Mark, icon: Icon, paint: MarkPaint, { n, start, step }: Grid) {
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
      // In color, widen the glass slightly around closely spaced dots so their reflections meet.
      const glass = !paint.uniform && icon.mosaic?.surface !== "tiles";
      const radius = glass ? Math.max(dot.r, Math.min(dot.r * 1.4, mark.grid.pitch * 0.58)) : dot.r;
      for (let row = slot(dot.y - radius); row < slot(dot.y + radius); row++) {
        const dy = start + ((row + 0.5) * step) / 5 - dot.y;
        const dx = Math.sqrt(Math.max(0, radius ** 2 - dy ** 2));
        span(row, dot.x - dx, dot.x + dx, i + 1);
      }
    }
  }
  return { field, layers };
}

function coverage(field: Uint32Array, n: number, i: number, j: number, visit: (index: number) => void) {
  for (let a = 0; a < 5; a++)
    for (let b = 0; b < 5; b++) {
      const index = field[(j * 5 + a) * 5 * n + i * 5 + b]!;
      if (index) visit(index - 1);
    }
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

function flatGlyph(grid: Grid, i: number, j: number, tone: number, mode: Mosaic["glyphs"], small: boolean) {
  const { start, step } = grid;
  const rand = hash(i, j);
  const v = clamp((tone + (rand - 0.5) * 0.11 * (tone > 0 ? 1 : 0.15)) * (small ? 1.45 : 1));
  const size = step * (small ? 0.09 + 0.91 * Math.sqrt(v) : mode === "glyphs" && v >= 0.08 ? 0.88 : 0.165 + 0.81 * v ** 0.7);
  return glyph(chooseGlyph(v, rand, mode, small), start + (i + 0.5) * step, start + (j + 0.5) * step, size);
}

function renderTemplate(mark: Mark, paint: MarkPaint, icon: Icon, grid: Grid, mode: Mosaic["glyphs"], small: boolean): MarkSvg {
  const { n } = grid;
  const { field, layers } = sample(mark, icon, paint, grid);
  const path: string[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let tone = 0;
      coverage(field, n, i, j, (index) => { tone += (layers[index]?.tone ?? 1) / 25; });
      if (tone < 0.04) continue;
      path.push(flatGlyph(grid, i, j, tone, mode, small));
    }
  }
  return { defs: "", body: path.length ? `<path fill="${paint.color}" d="${path.join("")}"/>` : "" };
}

type RGB = [number, number, number];
type Ink = { rgb: RGB; opacity: number };

function ink(hex: string): Ink {
  const value = hex.length === 4 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1);
  const channel = (at: number) => Number.parseInt(value.slice(at, at + 2), 16);
  const rgb: RGB = [channel(0), channel(2), channel(4)];
  return { rgb, opacity: value.length === 8 ? channel(6) / 255 : 1 };
}

const mix = (a: RGB, b: RGB, weight: number): RGB => [
  a[0] + (b[0] - a[0]) * weight,
  a[1] + (b[1] - a[1]) * weight,
  a[2] + (b[2] - a[2]) * weight,
];

// Nearby shades share a path, keeping many inline previews cheap to parse.
const color = (rgb: RGB) => `rgb(${rgb.map((v) => Math.min(255, Math.round(v / 3) * 3)).join(",")})`;

function addPath<Key>(groups: Map<Key, string[]>, key: Key, path: string) {
  const paths = groups.get(key);
  if (paths) paths.push(path);
  else groups.set(key, [path]);
}

function coloredCells(mark: Mark, paint: MarkPaint, icon: Icon, grid: Grid) {
  const { field, layers } = sample(mark, icon, paint, grid);
  const inks = (icon.shapes.length ? layers : mark.dots).map((layer) => layer.color ? ink(layer.color) : undefined);
  const fallback = ink(paint.color);
  const gradient = icon.mosaic?.gradient;
  const colors = gradient?.colors.map(ink) ?? [];
  const dx = gradient ? gradient.to.x - gradient.from.x : 0;
  const dy = gradient ? gradient.to.y - gradient.from.y : 0;
  const lengthSquared = dx ** 2 + dy ** 2;
  const tones = layers.map((layer) => layer.tone ?? 1);
  const { n, start, step } = grid;
  const inkAt = (i: number, j: number): Ink => {
    if (!gradient || colors.length < 2 || !Number.isFinite(lengthSquared) || !lengthSquared) return fallback;
    const x = start + (i + 0.5) * step - gradient.from.x;
    const y = start + (j + 0.5) * step - gradient.from.y;
    const position = clamp((x * dx + y * dy) / lengthSquared) * (colors.length - 1);
    const index = Math.min(colors.length - 2, Math.floor(position));
    const left = colors[index]!, right = colors[index + 1]!;
    const t = position - index;
    return { rgb: mix(left.rgb, right.rgb, t), opacity: left.opacity + (right.opacity - left.opacity) * t };
  };
  return Array.from({ length: n * n }, (_, at): Ink => {
    const i = at % n, j = Math.floor(at / n);
    const base = inkAt(i, j);
    const rgb: RGB = [0, 0, 0];
    let opacity = 0;
    coverage(field, n, i, j, (index) => {
      const source = inks[index] ?? base;
      const weight = (source.opacity * (tones[index] ?? 1)) / 25;
      opacity += weight;
      rgb[0] += source.rgb[0] * weight;
      rgb[1] += source.rgb[1] * weight;
      rgb[2] += source.rgb[2] * weight;
    });
    return { rgb, opacity };
  });
}

// Blend adjacent colors in premultiplied form so paper and cuts do not bleed into the ink.
function nearbyColor(cells: Ink[], i: number, j: number, n: number): RGB {
  const center = cells[j * n + i]!;
  const rgb = [...center.rgb] as RGB;
  let weight = center.opacity;
  for (const [x, y] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]] as const) {
    if (x < 0 || x >= n || y < 0 || y >= n) continue;
    const neighbor = cells[y * n + x]!;
    const bleed = 0.13;
    weight += neighbor.opacity * bleed;
    rgb[0] += neighbor.rgb[0] * bleed;
    rgb[1] += neighbor.rgb[1] * bleed;
    rgb[2] += neighbor.rgb[2] * bleed;
  }
  return [rgb[0] / weight, rgb[1] / weight, rgb[2] / weight];
}

// One registered reflection for the entire grid. The glyph paths give each bead its edge.
function beadPattern(id: string, start: number, step: number, accent: RGB) {
  const highlight = color(mix(accent, [255, 255, 255], 0.62));
  return (
    `<radialGradient id="${id}sheen" cx=".38" cy=".32" r=".62"><stop stop-color="${highlight}" stop-opacity=".75"/><stop offset=".23" stop-color="${highlight}" stop-opacity=".39"/><stop offset=".53" stop-color="${highlight}" stop-opacity=".03"/><stop offset=".68" stop-color="#100a21" stop-opacity=".12"/><stop offset="1" stop-color="#100a21" stop-opacity=".53"/></radialGradient>` +
    `<pattern id="${id}glass" patternUnits="userSpaceOnUse" x="${round(start, 6)}" y="${round(start, 6)}" width="${round(step, 6)}" height="${round(step, 6)}" viewBox="0 0 1 1">` +
    `<rect width="1" height="1" fill="url(#${id}sheen)"/></pattern>`
  );
}

function renderColor(mark: Mark, paint: MarkPaint, icon: Icon, grid: Grid, mosaic: Mosaic, pixels: number): MarkSvg {
  const { n, start, step } = grid;
  const { id } = paint;
  const tiny = pixels <= 32;
  const detail = clamp((pixels - 32) / 64);
  const paper = paint.tileScale !== undefined && icon.tile.cornerDots;
  const { glyphs: mode, surface } = mosaic;
  const paperFrom = ink(icon.tile.from).rgb;
  const paperTo = ink(icon.tile.to).rgb;
  const accent = ink(paint.accent).rgb;
  const main = ink(paint.color).rgb;
  const cells = coloredCells(mark, paint, icon, grid);
  const fills = new Map<string, string[]>();
  const reflections = new Map<number, string[]>();
  for (const [at, cell] of cells.entries()) {
    const tone = cell.opacity < 0.02 ? 0 : clamp(cell.opacity);
    if (!paper && !tone) continue;
    const i = at % n, j = Math.floor(at / n);
    const subject = tone ? nearbyColor(cells, i, j, n) : main;
    const opacity = paper ? 1 : tone;
    if (surface === "tiles") {
      addPath(fills, `fill="${color(subject)}" opacity="${round(opacity, 2)}"`, flatGlyph(grid, i, j, tone, mode, pixels <= 64));
      continue;
    }
    const u = (i + 0.5) / n, v = (j + 0.5) / n;
    const x = start + (i + 0.5) * step, y = start + (j + 0.5) * step;
    // A diagonal wash lights the field in related shades, leaving the glass detail to the pattern.
    const sweep = Math.exp(-((u - v * 0.72 - 0.08) ** 2 * 18 + (v - 0.34) ** 2 * 5));
    const light = Math.round(sweep * 6) / 6;
    const ground = mix(paperFrom, paperTo, Math.round((u + v) * 4) / 8);
    const paperInk = mix(ground, main, (tiny ? 0.15 : 0.23) + light * 0.14);
    const lit = mix(mix(subject, ground, (tiny ? 0.04 : 0.14) * (1 - light)), accent, 0.18 * light);
    const fill = color(paper ? mix(paperInk, lit, tiny ? Math.sqrt(tone) : tone) : lit);
    const form = mode === "mixed" || tiny ? "dots" : chooseGlyph(tone, 0, mode, false);
    const size = step * ((tiny ? 0.70 : 0.62) + 0.22 * Math.sqrt(tone));
    const path = glyph(form, x, y, size);
    addPath(fills, `fill="${fill}" opacity="${round(opacity, 2)}"`, path);
    if (detail > 0) {
      const gleam = mode === "mixed" ? 0.65 + 0.35 * light : 0.8;
      const strength = round(detail * gleam * (0.45 + 0.55 * tone) * opacity, 1);
      if (strength > 0) addPath(reflections, strength, path);
    }
  }
  return {
    defs: reflections.size ? beadPattern(id, start, step, accent) : "",
    body: [
      ...[...fills].map(([fill, paths]) => `<path ${fill} d="${paths.join("")}"/>`),
      ...[...reflections].map(([opacity, paths]) => `<path fill="url(#${id}glass)" opacity="${opacity}" d="${paths.join("")}"/>`),
    ].join(""),
  };
}

function renderMark(mark: Mark, paint: MarkPaint, icon: Icon): MarkSvg {
  const settings = mosaicOf(icon);
  const scale = paint.tileScale ?? 1;
  const pixels = (paint.pixels ?? Infinity) / scale;
  const small = pixels <= 64;
  const templateLimit = small ? Math.min(32, Math.max(12, Math.round(pixels))) : pixels < 128 ? 32 : Infinity;
  const colorLimit = Math.max(Math.min(32, Math.round(pixels)), Math.floor(pixels / 2.5));
  const limit = paint.uniform ? templateLimit : colorLimit;
  const n = Math.max(1, Math.min(settings.cells, limit));
  const step = mark.box / (scale * n);
  const grid = { n, start: (mark.box - n * step) / 2, step };
  return paint.uniform ? renderTemplate(mark, paint, icon, grid, settings.glyphs, small) : renderColor(mark, paint, icon, grid, settings, pixels);
}

export const mosaic: Style = {
  id: "mosaic",
  name: "Mosaic",
  skill: "mosaic-icons",
  finishes: ["flat"],
  summary: "A grid of glass beads or flat tiles with a shared outline and color gradient.",
  renderMark,
};
