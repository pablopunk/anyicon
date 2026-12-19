/** The glass and the paper share a single grid. */
import { crossings, round } from "../geometry";
import type { Icon, Mark, Mosaic } from "../model";
import type { MarkPaint, MarkSvg, Style } from "./index";

export const mosaicOf = (icon: Icon): Mosaic => ({ cells: 48, glyphs: "mixed", ...icon.mosaic });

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
      const radius = paint.uniform ? dot.r : Math.max(dot.r, Math.min(dot.r * 1.4, mark.grid.pitch * 0.58));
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

function renderTemplate(mark: Mark, paint: MarkPaint, icon: Icon, grid: Grid, mode: Mosaic["glyphs"], small: boolean): MarkSvg {
  const { n, start, step } = grid;
  const { field, layers } = sample(mark, icon, paint, grid);
  const path: string[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let tone = 0;
      coverage(field, n, i, j, (index) => { tone += (layers[index]?.tone ?? 1) / 25; });
      if (tone < 0.04) continue;
      const rand = hash(i, j);
      const v = clamp((tone + (rand - 0.5) * 0.11) * (small ? 1.45 : 1));
      const size = step * (small ? 0.09 + 0.91 * Math.sqrt(v) : mode === "glyphs" && v >= 0.08 ? 0.88 : 0.165 + 0.81 * v ** 0.7);
      path.push(glyph(chooseGlyph(v, rand, mode, small), start + (i + 0.5) * step, start + (j + 0.5) * step, size));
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

function glassCells(mark: Mark, paint: MarkPaint, icon: Icon, grid: Grid) {
  const { field, layers } = sample(mark, icon, paint, grid);
  const inks = (icon.shapes.length ? layers : mark.dots).map((layer) => ink(layer.color ?? paint.color));
  const tones = layers.map((layer) => layer.tone ?? 1);
  const { n } = grid;
  return Array.from({ length: n * n }, (_, at): Ink => {
    const rgb: RGB = [0, 0, 0];
    let opacity = 0;
    coverage(field, n, at % n, Math.floor(at / n), (index) => {
      const source = inks[index]!;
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

// A repeating bevel lets every tessera catch the light without an SVG gradient per cell.
function glassPattern(id: string, start: number, step: number, accent: RGB) {
  const highlight = color(mix(accent, [255, 255, 255], 0.64));
  return (
    `<linearGradient id="${id}sheen" x2="1" y2="1"><stop stop-color="${highlight}" stop-opacity=".5"/><stop offset=".34" stop-color="${highlight}" stop-opacity=".12"/><stop offset=".53" stop-color="${highlight}" stop-opacity="0"/><stop offset=".81" stop-color="#09061a" stop-opacity=".16"/><stop offset="1" stop-color="#09061a" stop-opacity=".38"/></linearGradient>` +
    `<linearGradient id="${id}bevel" x2="1" y2="1"><stop stop-color="${highlight}" stop-opacity=".42"/><stop offset=".62" stop-color="${highlight}" stop-opacity="0"/><stop offset="1" stop-color="#09061a" stop-opacity=".37"/></linearGradient>` +
    `<pattern id="${id}glass" patternUnits="userSpaceOnUse" x="${round(start, 6)}" y="${round(start, 6)}" width="${round(step, 6)}" height="${round(step, 6)}" viewBox="0 0 1 1">` +
    `<path d="M0 0H1V1H0Z M.17 .04H.83Q.96 .04 .96 .17V.83Q.96 .96 .83 .96H.17Q.04 .96 .04 .83V.17Q.04 .04 .17 .04Z" fill="#09061a" opacity=".48" fill-rule="evenodd"/>` +
    `<rect x=".04" y=".04" width=".92" height=".92" rx=".13" fill="url(#${id}sheen)" stroke="url(#${id}bevel)" stroke-width=".054"/>` +
    `<path d="M.12 .35V.17Q.12 .12 .17 .12H.65L.35 .2Z" fill="url(#${id}bevel)"/></pattern>`
  );
}

function renderGlass(mark: Mark, paint: MarkPaint, icon: Icon, grid: Grid, mode: Mosaic["glyphs"], pixels: number): MarkSvg {
  const { n, start, step } = grid;
  const { id } = paint;
  const detail = clamp((pixels - 32) / 80);
  const paper = paint.tileScale !== undefined && icon.tile.cornerDots;
  const paperFrom = ink(icon.tile.from).rgb;
  const paperTo = ink(icon.tile.to).rgb;
  const accent = ink(paint.accent).rgb;
  const cells = glassCells(mark, paint, icon, grid);
  const fills = new Map<string, string[]>();
  const motifs = new Map<string, string[]>();
  const reflections = new Map<number, string[]>();
  const custom = mode !== "mixed" && mode !== "squares" && pixels >= 48;
  for (const [at, cell] of cells.entries()) {
    if (cell.opacity < 0.02) continue;
    const i = at % n, j = Math.floor(at / n);
    const u = (i + 0.5) / n, v = (j + 0.5) / n;
    const x = start + (i + 0.5) * step, y = start + (j + 0.5) * step;
    // Broad pools of light keep the mark readable even when its facets are smaller than a pixel.
    const light = Math.exp(-((u - 0.31) ** 2 + (v - 0.28) ** 2) * 13);
    const bounce = Math.exp(-((u - 0.79) ** 2 + (v - 0.71) ** 2) * 18);
    const shade = mix(paperFrom, paperTo, (u + v) / 2);
    const lit = mix(mix(nearbyColor(cells, i, j, n), shade, 0.22 * (1 - light)), accent, 0.32 * light + 0.16 * bounce);
    // Let the color under the bevel extend slightly into the seam so antialiasing cannot expose the tile.
    const tile = glyph("squares", x, y, step * 1.055);
    const fill = color(lit);
    addPath(fills, `fill="${fill}" opacity="${round(cell.opacity * (custom ? 0.44 : 1), 2)}"`, tile);
    if (custom) {
      // Set the chosen glyph into the glass while keeping a wash of color between the pieces.
      const form = chooseGlyph(cell.opacity, hash(i, j), mode, false);
      const path = glyph(form, x, y, step * (mode === "glyphs" ? 0.88 : 0.45 + 0.49 * Math.sqrt(cell.opacity)));
      addPath(motifs, `fill="${fill}" opacity="${round(cell.opacity, 2)}"`, path);
    }
    if (detail > 0) {
      const tilt = mode === "mixed" ? 0.72 + 0.28 * hash(i, j) : 0.86;
      const strength = round(detail * (0.48 + 0.52 * light) * tilt * cell.opacity, 1);
      if (strength > 0) addPath(reflections, strength, glyph("squares", x, y, step));
    }
  }
  const span = round(n * step, 6), offset = round(start, 6);
  const backdrop = `<rect x="${offset}" y="${offset}" width="${span}" height="${span}"`;
  const defs = [
    paper ? `<radialGradient id="${id}wash" cx=".28" cy=".27" r=".72"><stop stop-color="${paint.color}" stop-opacity=".2"/><stop offset="1" stop-color="${paint.color}" stop-opacity="0"/></radialGradient>` : "",
    reflections.size || (paper && detail > 0) ? glassPattern(id, start, step, accent) : "",
  ].join("");
  return {
    defs,
    body: [
      paper ? `${backdrop} fill="url(#${id}wash)"/>` : "",
      paper && detail > 0 ? `${backdrop} fill="url(#${id}glass)" opacity="${round(detail * 0.16, 2)}"/>` : "",
      ...[...fills, ...motifs].map(([fill, paths]) => `<path ${fill} d="${paths.join("")}"/>`),
      ...[...reflections].map(([opacity, paths]) => `<path fill="url(#${id}glass)" opacity="${opacity}" d="${paths.join("")}"/>`),
    ].join(""),
  };
}

function renderMark(mark: Mark, paint: MarkPaint, icon: Icon): MarkSvg {
  const { cells, glyphs } = mosaicOf(icon);
  const scale = paint.tileScale ?? 1;
  const pixels = (paint.pixels ?? Infinity) / scale;
  const small = pixels <= 64;
  const templateLimit = small ? Math.min(32, Math.max(12, Math.round(pixels))) : pixels < 128 ? 32 : Infinity;
  const glassLimit = Math.max(Math.min(32, Math.round(pixels)), Math.floor(pixels / 2.5));
  const limit = paint.uniform ? templateLimit : glassLimit;
  const n = Math.max(1, Math.min(cells, limit));
  const step = mark.box / (scale * n);
  const grid = { n, start: (mark.box - n * step) / 2, step };
  return paint.uniform ? renderTemplate(mark, paint, icon, grid, glyphs, small) : renderGlass(mark, paint, icon, grid, glyphs, pixels);
}

export const mosaic: Style = {
  id: "mosaic",
  name: "Mosaic",
  skill: "mosaic-icons",
  finishes: ["flat"],
  summary: "A grid of glass tesserae with beveled reflections and soft color transitions. Layer outlines with different tones to draw the subject.",
  renderMark,
};
