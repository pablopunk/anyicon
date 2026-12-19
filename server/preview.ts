/** Previews the model can see: true pixels at real sizes, zoomed without smoothing, on the backgrounds they live on. */
import { round, shapesForBox } from "../src/icon/geometry";
import { type Icon, markFor } from "../src/icon/model";
import { iconSvg } from "../src/icon/render";
import { styleOf } from "../src/icon/styles/index";
import { type Cell, sheet, svgPixels, svgPng } from "./raster";

export const DEFAULT_PREVIEWS = ["menubar", "tile", "construction"] as const;
export const PREVIEW_KINDS = [...DEFAULT_PREVIEWS, "detail"] as const;
export type PreviewKind = (typeof PREVIEW_KINDS)[number];
export type Preview = { kind: PreviewKind; caption: string; png: Uint8Array };

const BAR_LIGHT = "#ECEAF0";
const BAR_DARK = "#26242B";
const zoomFor = (px: number, target = 128) => Math.max(1, Math.round(target / px));

function menubar(icon: Icon, points: readonly number[]): Preview {
  const glyph = (px: number, color: string, backdrop: string): Cell => ({
    pixels: svgPixels(iconSvg(icon, { size: px, shape: "none", color }), px),
    zoom: zoomFor(px),
    backdrop,
  });
  const row = (color: string, backdrop: string) =>
    points.flatMap((pt) => [glyph(pt, color, backdrop), glyph(pt * 2, color, backdrop)]);
  const png = sheet([row("#000000", BAR_LIGHT), row("#FFFFFF", BAR_DARK), row(icon.colors.menubar, BAR_DARK), row(icon.colors.menubar, BAR_LIGHT)]);
  const sizes = points.map((pt) => `${pt} pt @1x (${pt} px), ${pt} pt @2x (${pt * 2} px)`).join(", ");
  return {
    kind: "menubar",
    png,
    caption: `Menu bar glyph, true pixels zoomed without smoothing. Columns, left to right: ${sizes}. Rows: black template on a light bar, white on a dark bar, colored (${icon.colors.menubar}) on dark, colored on light. Sizes below ${icon.smallBelow} px use the ${icon.small?.dots.length ? "small mark" : "full mark (no small mark yet)"}.`,
  };
}

function tile(icon: Icon): Preview {
  const sizes = [16, 32, 64, 128, 256];
  const cell = (px: number, backdrop: string): Cell => ({
    pixels: svgPixels(iconSvg(icon, { size: px }), px),
    zoom: px <= 64 ? zoomFor(px) : 1,
    backdrop,
  });
  const png = sheet([sizes.map((px) => cell(px, "#F5F5F7")), sizes.map((px) => cell(px, "#1E1E1E"))]);
  return {
    kind: "tile",
    png,
    caption: `App icon tile at ${sizes.join(", ")} px (16–64 zoomed to true pixels; 128 and 256 at actual size), on a light and a dark desktop.`,
  };
}

/** The mark large with its construction: grid points, shape outlines, and the dots in the mark's color. */
function construction(icon: Icon): Preview {
  const cells: Cell[] = [];
  const variants = icon.small?.dots.length ? (["full", "small"] as const) : (["full"] as const);
  for (const variant of variants) {
    const mark = markFor(icon, undefined, variant);
    const { box, grid } = mark;
    const points: string[] = [];
    for (let row = Math.ceil(-grid.y / grid.pitch); grid.y + row * grid.pitch <= box; row++) {
      const start = grid.x + grid.slant * row;
      for (let column = Math.ceil(-start / grid.pitch); start + column * grid.pitch <= box; column++)
        points.push(`<circle cx="${round(start + column * grid.pitch)}" cy="${round(grid.y + row * grid.pitch)}" r="${round(box / 160)}"/>`);
    }
    const shapes = variant === "small" ? shapesForBox(icon.shapes, icon.box, box, icon.dot) : icon.shapes;
    const outlines = shapes
      .map((shape) => {
        const corners = shape.corners.map((c) => `${c.x},${c.y}`).join(" ");
        const dash = shape.op === "cut" ? ` stroke-dasharray="${box / 64}"` : "";
        return `<polygon points="${corners}" fill="none" stroke="#3CC8FF" stroke-width="${box / 256}"${dash}/>`;
      })
      .join("");
    const painted = styleOf(icon).renderMark(mark, { color: icon.colors.mark, accent: icon.colors.accent, finish: "flat", id: `c${variant}` }, icon);
    const frame = `<rect x="0" y="0" width="${box}" height="${box}" fill="none" stroke="#666" stroke-width="${box / 256}"/>`;
    const defs = painted.defs ? `<defs>${painted.defs}</defs>` : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}">${defs}${frame}<g fill="#5A5A5A">${points.join("")}</g>${painted.body}${outlines}</svg>`;
    cells.push({ pixels: svgPixels(svg, variant === "full" ? 512 : Math.round((512 * mark.box) / icon.box)), zoom: 1, backdrop: "#141414" });
  }
  return {
    kind: "construction",
    png: sheet([cells], "#808080"),
    caption: `Construction view: the ${variants.join(" and the ")} mark at 512 px per ${icon.box} units, with grid points (gray), shape outlines (blue; dashed = cut) and the box frame.`,
  };
}

export function renderPreviews(icon: Icon, kinds: readonly PreviewKind[], points: readonly number[] = [16, 18]): Preview[] {
  return kinds.map((kind) => {
    if (kind === "menubar") return menubar(icon, points);
    if (kind === "tile") return tile(icon);
    if (kind === "construction") return construction(icon);
    return { kind, png: svgPng(iconSvg(icon, { size: 512 }), 512), caption: "Finished icon at 512 px. Check joins, dot spacing and foreground edges." };
  });
}
