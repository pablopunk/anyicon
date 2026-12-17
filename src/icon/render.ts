/**
 * One renderer for every output: the browser preview, the model's previews and every exported file are this SVG
 * (rasterized by resvg on the server). Nothing is drawn anywhere else, so nothing drifts.
 */
import { round } from "./geometry";
import { type Finish, type Icon, markFor, type TileShape } from "./model";
import { styleOf } from "./styles/index";

export type RenderOptions = {
  /** Output pixels. Sets width/height, picks the full or small mark, and how much tile texture shows. */
  size?: number;
  /** Tile shape; "none" draws the mark alone. Default: the icon's tile shape. */
  shape?: TileShape;
  /** Which layers: everything, only the tile background (Android background), or only the mark (foreground). */
  layer?: "all" | "background" | "mark";
  /** Share of the canvas the tile takes, centered (macOS draws its tile at 824 of 1024). */
  inset?: number;
  /** A soft drop shadow under an inset tile. */
  shadow?: boolean;
  /** Share of the canvas the mark's box takes. Default: tile.scale × inset, or 1 without a tile. */
  markScale?: number;
  /** A flat single color (templates, monochrome layers). */
  color?: string;
  finish?: Finish;
  variant?: "auto" | "full" | "small";
};

let drawings = 0;

/** Apple-like continuous corners: a superellipse. */
function squirclePath(x: number, y: number, side: number): string {
  const n = 5;
  const half = side / 2;
  const points: string[] = [];
  for (let index = 0; index < 72; index++) {
    const t = (index / 72) * 2 * Math.PI;
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    const px = x + half + half * Math.sign(cos) * Math.abs(cos) ** (2 / n);
    const py = y + half + half * Math.sign(sin) * Math.abs(sin) ** (2 / n);
    points.push(`${round(px, 2)} ${round(py, 2)}`);
  }
  return `M${points.join("L")}Z`;
}

function tileOutline(shape: TileShape, x: number, side: number): string {
  if (shape === "circle") return `<circle cx="${x + side / 2}" cy="${x + side / 2}" r="${side / 2}"/>`;
  if (shape === "rounded") {
    const r = round(side * 0.225);
    return `<rect x="${x}" y="${x}" width="${side}" height="${side}" rx="${r}"/>`;
  }
  if (shape === "squircle") return `<path d="${squirclePath(x, x, side)}"/>`;
  return `<rect x="${x}" y="${x}" width="${side}" height="${side}"/>`;
}

/** The faint corner dot field: densest in the top-left and bottom-right corners, fading toward the center. */
function cornerDots(x: number, side: number, color: string, strength: number): string {
  const dots: string[] = [];
  const step = side / 28;
  for (let row = 1; row < 28; row++) {
    for (let col = 1; col < 28; col++) {
      const u = col / 28, v = row / 28;
      const distance = Math.min(Math.hypot(u - 0.1, v - 0.1), Math.hypot(u - 0.9, v - 0.9));
      const near = Math.max(0, 1 - distance / 0.48);
      // A quiet field in the other two corners, with clear space under the mark.
      const outer = Math.min(1, Math.max(0, (Math.hypot(u - 0.5, v - 0.5) - 0.24) * 4));
      const weight = 0.65 * near + 0.35 * outer;
      if (weight < 0.06) continue;
      dots.push(
        `<circle cx="${round(x + col * step, 2)}" cy="${round(x + row * step, 2)}" r="${round(side * (0.002 + 0.0065 * weight), 3)}" opacity="${round(0.36 * strength * weight, 3)}"/>`,
      );
    }
  }
  return `<g fill="${color}">${dots.join("")}</g>`;
}

/** The icon as an SVG string in a 100-unit canvas. */
export function iconSvg(icon: Icon, options: RenderOptions = {}): string {
  const id = `ai${(drawings++).toString(36)}`;
  const shape = options.shape ?? icon.tile.shape;
  const hasTile = shape !== "none";
  const inset = options.inset ?? 1;
  const tileSide = round(100 * inset);
  const tileX = round((100 - tileSide) / 2);
  const markScale = options.markScale ?? (hasTile ? icon.tile.scale * inset : 1);
  const size = options.size;
  // Tile texture fades out at small sizes so the outline and the mark stay clear (rule 8).
  const detail = size === undefined ? 1 : Math.min(1, Math.max(0, (size - 24) / 104));
  const defs: string[] = [];
  const parts: string[] = [];
  const layer = options.layer ?? "all";
  const { tile } = icon;
  /** The tile's glass rim, drawn over the mark so a mark that reaches the edge still sits inside the tile. */
  let rim = "";

  if (hasTile && layer !== "mark") {
    const outline = tileOutline(shape, tileX, tileSide);
    defs.push(`<clipPath id="${id}c">${outline}</clipPath>`);
    defs.push(
      `<linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${tile.from}"/><stop offset="1" stop-color="${tile.to}"/></linearGradient>`,
    );
    if (options.shadow) {
      defs.push(
        `<filter id="${id}s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${round(tileSide * 0.012)}"/></filter>`,
      );
      parts.push(
        `<g filter="url(#${id}s)" opacity=".35" transform="translate(0 ${round(tileSide * 0.012)})">${outline}</g>`,
      );
    }
    const inner: string[] = [`<rect x="${tileX}" y="${tileX}" width="${tileSide}" height="${tileSide}" fill="url(#${id}b)"/>`];
    // A soft sheen from the top edge, part of the glass rim look. Squares are masked by the platform: no rim there.
    const glassEdge = tile.rim && shape !== "square";
    if (glassEdge) defs.push(
      `<linearGradient id="${id}h" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".16"/><stop offset=".2" stop-color="#fff" stop-opacity=".04"/><stop offset=".9" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
    );
    if (glassEdge) inner.push(`<rect x="${tileX}" y="${tileX}" width="${tileSide}" height="${tileSide}" fill="url(#${id}h)"/>`);
    if (tile.glow) {
      defs.push(
        `<radialGradient id="${id}w"><stop stop-color="${tile.glow}" stop-opacity=".75"/><stop offset=".5" stop-color="${tile.glow}" stop-opacity=".35"/><stop offset="1" stop-color="${tile.glow}" stop-opacity="0"/></radialGradient>`,
      );
      inner.push(`<circle cx="50" cy="50" r="${round(tileSide * 0.44)}" fill="url(#${id}w)"/>`);
    }
    const rimWidth = round(Math.max(0.8, size ? 100 / size : 0.8) * 1.2, 2);
    if (tile.cornerDots && detail > 0 && icon.style !== "mosaic") {
      const dots = cornerDots(tileX, tileSide, icon.colors.accent, detail);
      if (glassEdge) {
        // Keep the dots off the glass rim: clip them to the tile shrunk past the rim's inner edge.
        const gap = round(rimWidth * 1.5, 2);
        defs.push(`<clipPath id="${id}d">${tileOutline(shape, round(tileX + gap, 2), round(tileSide - 2 * gap, 2))}</clipPath>`);
        inner.push(`<g clip-path="url(#${id}d)">${dots}</g>`);
      } else inner.push(dots);
    }
    parts.push(`<g clip-path="url(#${id}c)">${inner.join("")}</g>`);
    if (glassEdge) {
      defs.push(
        `<linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${icon.colors.accent}" stop-opacity=".55"/><stop offset=".4" stop-color="${icon.colors.accent}" stop-opacity=".18"/><stop offset=".65" stop-color="${icon.colors.accent}" stop-opacity=".06"/><stop offset="1" stop-color="${icon.colors.accent}" stop-opacity=".35"/></linearGradient>`,
      );
      const r = rimWidth / 2;
      rim = `<g fill="none" stroke="url(#${id}m)" stroke-width="${rimWidth}">${tileOutline(shape, round(tileX + r, 2), round(tileSide - rimWidth, 2))}</g>`;
    }
  }

  if (layer !== "background") {
    const markPixels = size === undefined ? undefined : size * markScale;
    const mark = markFor(icon, markPixels, options.variant);
    const finish = options.color ? "flat" : (options.finish ?? icon.finish);
    const painted = styleOf(icon).renderMark(
      mark,
      {
        color: options.color ?? icon.colors.mark, accent: icon.colors.accent, finish, id,
        uniform: options.color !== undefined, pixels: markPixels,
        tileScale: hasTile && layer === "all" ? markScale / inset : undefined,
      },
      icon,
    );
    const scale = (100 * markScale) / mark.box;
    const offset = round((100 - 100 * markScale) / 2, 3);
    if (painted.defs) defs.push(painted.defs);
    const placed = `<g transform="translate(${offset} ${offset}) scale(${round(scale, 5)})">${painted.body}</g>`;
    // A mark may run past the tile (a trail streaming off the edge): the tile masks it. The mark layer alone is left
    // whole, for platforms that mask the layers themselves.
    parts.push(hasTile && layer !== "mark" ? `<g clip-path="url(#${id}c)">${placed}</g>` : placed);
  }
  parts.push(rim);

  const dimensions = size ? ` width="${size}" height="${size}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg"${dimensions} viewBox="0 0 100 100">${defs.length ? `<defs>${defs.join("")}</defs>` : ""}${parts.join("")}</svg>`;
}

/** The mark alone in its own box units, for source files: a single path when flat. */
export function markSourceSvg(icon: Icon, variant: "full" | "small", color = "currentColor"): string {
  const mark = markFor(icon, undefined, variant);
  const painted = styleOf(icon).renderMark(mark, { color, accent: icon.colors.accent, finish: "flat", id: "m", uniform: true }, icon);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${mark.box} ${mark.box}">${painted.body}</svg>\n`;
}
