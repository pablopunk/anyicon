/** "dotted": a mark made only of round dots on a grid. No outline, no fill between dots (rule 6). */
import { insideShape, round, shapesForBox } from "../geometry";
import { FINISHES, type Dot, type Icon, type Mark } from "../model";
import type { MarkPaint, MarkSvg, Style } from "./index";

type Painted = Dot & { opacity?: number };

/** 0 at the top-left corner of the box, 1 at the bottom-right. */
const diagonal = (dot: Dot, box: number) => Math.min(1, Math.max(0, (dot.x + dot.y) / (2 * box)));

function circles(dots: readonly Painted[], fill: string): string {
  return dots
    .map(({ x, y, r, opacity }) => {
      const alpha = opacity === undefined ? "" : ` opacity="${round(opacity)}"`;
      return `<circle cx="${round(x)}" cy="${round(y)}" r="${round(r)}" fill="${fill}"${alpha}/>`;
    })
    .join("");
}

/** All dots as one path, so a flat mark is a single shape (the shipped `boltPath`). */
export function dotsPath(dots: readonly Dot[]): string {
  return dots
    .map(({ x, y, r }) => {
      const radius = round(r);
      return `M${round(x - r)} ${round(y)}a${radius} ${radius} 0 1 0 ${round(2 * r)} 0a${radius} ${radius} 0 1 0 ${round(-2 * r)} 0z`;
    })
    .join("");
}

/**
 * In one-color drawings, the dots under a shape marked "hole" or "hide" (the last add shape over the dot decides) are
 * left out: a hole in dots is simply no dots. A "gap" shape clears the dots of the shapes behind it that sit within
 * about a dot of its outline.
 */
function monoDots(mark: Mark, icon: Icon): readonly Dot[] {
  if (!icon.shapes.some((s) => s.mono)) return mark.dots;
  const adds = (mark.box === icon.box ? icon.shapes : shapesForBox(icon.shapes, icon.box, mark.box, icon.dot)).filter((s) => s.op === "add");
  const reach = mark.grid.pitch * 0.9;
  return mark.dots.filter((dot) => {
    const at = adds.findLastIndex((s) => insideShape(s, dot));
    const top = adds[at];
    if (top?.mono === "hole" || top?.mono === "hide") return false;
    return !adds.some((s, i) => i > at && s.mono === "gap" && !insideShape(s, dot) && outlineDistance(s.corners, dot) < reach);
  });
}

/** How far a point is from an outline's edges. */
function outlineDistance(corners: readonly { x: number; y: number }[], p: { x: number; y: number }): number {
  let best = Infinity;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  });
  return best;
}

/** Each color's dots are drawn with the finish in that color; the mark color is the default. */
function renderMark(mark: Mark, paint: MarkPaint, icon: Icon): MarkSvg {
  const groups = new Map<string, Dot[]>();
  for (const dot of paint.uniform ? monoDots(mark, icon) : mark.dots) {
    const color = paint.uniform ? paint.color : (dot.color ?? paint.color);
    groups.set(color, [...(groups.get(color) ?? []), dot]);
  }
  const parts = [...groups].map(([color, dots], index) =>
    renderGroup({ ...mark, dots }, { ...paint, color, id: groups.size > 1 ? `${paint.id}c${index}` : paint.id }),
  );
  return { defs: parts.map((p) => p.defs).join(""), body: parts.map((p) => p.body).join("") };
}

function renderGroup(mark: Mark, { color, accent, finish, id }: MarkPaint): MarkSvg {
  const { box } = mark;
  const dots: Painted[] = mark.dots.map((dot) => {
    const at = diagonal(dot, box);
    if (finish === "fade") return { ...dot, opacity: 1 - 0.85 * at };
    if (finish === "halftone") return { ...dot, r: dot.r * (1.1 - 0.75 * at) };
    return dot;
  });
  switch (finish) {
    case "flat":
      return { defs: "", body: `<path fill="${color}" d="${dotsPath(mark.dots)}"/>` };
    case "gradient":
      return {
        defs: `<linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${box}"><stop stop-color="${accent}"/><stop offset=".45" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity=".6"/></linearGradient>`,
        body: circles(dots, `url(#${id}g)`),
      };
    case "glow":
      return {
        defs: `<filter id="${id}f" filterUnits="userSpaceOnUse" x="${-box / 2}" y="${-box / 2}" width="${box * 2}" height="${box * 2}"><feGaussianBlur stdDeviation="${round(box / 16)}"/></filter>`,
        body: `<g filter="url(#${id}f)" opacity=".8">${circles(dots, color)}</g>${circles(dots, color)}`,
      };
    case "glass":
      // Each dot is a small glass bead: a pale highlight at its top left, the color, then a translucent edge.
      return {
        defs: `<radialGradient id="${id}r" cx=".35" cy=".28" r=".8"><stop stop-color="${accent}"/><stop offset=".45" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity=".55"/></radialGradient>`,
        body: circles(dots, `url(#${id}r)`),
      };
    default:
      return { defs: "", body: circles(dots, color) };
  }
}

export const dotted: Style = {
  id: "dotted",
  name: "Dots",
  summary: "A mark built only from round dots on a grid, filled row by row inside straight-edged outlines.",
  skill: "dotted-icons",
  finishes: FINISHES,
  renderMark,
};
