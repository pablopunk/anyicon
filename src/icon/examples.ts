import { ellipse, insideShape, outlineDistance } from "./geometry";
import { mosaicExample, SHARED_EXAMPLE_NAMES, type MosaicName, type SharedExampleName } from "./mosaic-examples";
import type { Dot, Icon, Shape } from "./model";
import { orbitExample } from "./orbit";
import { mix } from "./styles/emblem";
import { fitGrid } from "./taper";

export const EXAMPLE_NAMES = SHARED_EXAMPLE_NAMES;

/** Reduce the tonal layers to silhouettes and open spaces for the three relief and dot styles. */
function outlines(name: Exclude<SharedExampleName, "orbit">, layers: Shape[]): Shape[] {
  const part = (id: string, op: Shape["op"] = "add"): Shape => ({
    id,
    op,
    corners: layers.find((s) => s.id === id)!.corners,
  });
  const cut = (id: string) => part(id, "cut");
  switch (name) {
    case "boo":
      return [part("body"), cut("eye-46"), cut("eye-67"), cut("smile")];
    case "tempo":
      return [part("beam"), part("note-27"), part("note-67"), part("spark")];
    case "cherry":
      return [
        part("left-stem"),
        part("right-stem"),
        part("left-leaf"),
        part("right-leaf"),
        part("fruit-30"),
        part("fruit-70"),
        cut("glint-30"),
        cut("glint-70"),
      ];
    case "sundown":
      return [
        part("sun"),
        ...[0, 1, 2].map((i) => {
          const wave = part("wave-" + i);
          return { ...wave, corners: wave.corners.map((p) => ({ x: p.x, y: p.y + 0.75 + i * 0.85 })) };
        }),
      ];
    case "papillon": {
      const shapes = [part("body"), part("head")];
      for (const side of ["left", "right"]) {
        shapes.push(part(side + "-wing"), part(side + "-antenna"), part(side + "-tip"), cut(side + "-eye"));
        const sign = side === "left" ? -1 : 1;
        for (const [x, y, rx, ry] of [
          [9.6, 10.1, 1.05, 2.1],
          [5.8, 13.8, 0.72, 1.4],
        ] as const) {
          const corners = ellipse(0, 0, rx, ry).map((p) => ({
            x: 16 + sign * (x + 0.72 * p.x - 0.69 * p.y),
            y: y + 0.69 * p.x + 0.72 * p.y,
          }));
          shapes.push({ id: side + "-spot-" + x, op: "cut", corners });
        }
      }
      return shapes;
    }
  }
}

// A single dotted row follows narrow strokes better than a clipped square grid.
// The stroke builder walks one side forward and the other backward.
function strokeDots({ corners }: Shape, pitch: number, r: number): Dot[] {
  const points = corners.slice(0, corners.length / 2).map((a, i) => {
    const b = corners[corners.length - 1 - i]!;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  });
  const dots: Dot[] = [];
  let remaining = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      length = Math.hypot(dx, dy);
    while (remaining < length) {
      dots.push({ x: a.x + (dx * remaining) / length, y: a.y + (dy * remaining) / length, r });
      remaining += pitch;
    }
    remaining -= length;
  }
  return dots;
}

function exampleDots(icon: Icon) {
  const isStroke = (s: Shape) => s.id.startsWith("wave-") || s.id.endsWith("-stem") || s.id.endsWith("-antenna");
  const adds = icon.shapes.filter((s) => s.op === "add" && !isStroke(s) && !s.id.endsWith("-tip"));
  const cuts = icon.shapes.filter((s) => s.op === "cut");
  const dots = fitGrid(
    icon,
    (p) => {
      const distance = (s: Shape) => outlineDistance(s.corners, p) * (insideShape(s, p) ? 1 : -1);
      return Math.min(Math.max(...adds.map(distance)), -Math.max(...cuts.map(distance)));
    },
    0.15,
  );
  for (const shape of icon.shapes.filter(isStroke)) {
    const wave = shape.id.startsWith("wave-");
    const thin = shape.id.endsWith("-antenna");
    const row = strokeDots(shape, wave ? 1.31 : thin ? 0.72 : 1.04, wave ? 0.54 : thin ? 0.27 : 0.42);
    for (const dot of row) {
      if (adds.some((s) => insideShape(s, dot))) continue;
      if (dots.every((d) => Math.hypot(dot.x - d.x, dot.y - d.y) > d.r + dot.r + 0.07)) dots.push(dot);
    }
  }
  return dots;
}

export function styleExample(name: MosaicName, style: string): Icon {
  const icon = mosaicExample(name);
  if (style === "mosaic") return icon;
  if (name === "neon-disco") throw new Error("Choose Mosaic with set_style before starting Neon Disco.");
  icon.style = style;
  icon.finish = "glass";
  const ink = icon.colors.mark,
    paper = icon.tile.from;
  const dark = name === "orbit" || name === "boo" || name === "sundown";
  icon.colors.accent = mix(ink, "#ffffff", dark ? 0.85 : 0.66);
  if (style === "emblem" && dark) icon.colors.accent = mix(ink, paper, 0.68);
  icon.tile = {
    ...icon.tile,
    from: mix(paper, "#ffffff", 0.08),
    to: mix(paper, "#000000", dark ? 0.34 : 0.08),
    glow: mix(paper, ink, 0.14),
    rim: true,
    scale: style === "dotted" ? 0.95 : 0.87,
  };
  icon.emblem = {
    radius: 0.19,
    rim: 0.29,
    edge: mix(ink, "#ffffff", 0.48),
    shadow: dark ? 0.42 : 0.24,
    textureDot: 0.74,
    textureAngle: -48,
    textureAlpha: [1, 0.94, 0.18, 0.04, 0.86, 0.12],
    textureLight: 0.46,
    textureShrink: 0.35,
  };
  if (name === "orbit") {
    // Leave more space at the crossing when the planet and ring share an ink.
    const planet = orbitExample(style, 0.45);
    icon.shapes = planet.shapes.map(({ id, op, corners, mono }) => ({
      id,
      op,
      corners,
      ...(mono && { mono }),
      ...(id === "ring" && { edge: icon.colors.accent }),
    }));
    icon.dots = planet.dots.map(({ x, y, r }) => ({ x, y, r }));
    icon.grid = planet.grid;
    icon.dot = planet.dot;
    icon.tile.scale = 0.84;
  } else {
    icon.shapes = outlines(name, icon.shapes);
    icon.grid = { x: 16, y: 16, pitch: 1.04, slant: 0 };
    icon.dot = 0.83;
    // Give front pieces their own rim so the renderer covers the stem ends.
    for (const shape of icon.shapes) {
      if (shape.id.startsWith("fruit-") || shape.id.startsWith("note-")) shape.edge = mix(ink, "#ffffff", 0.42);
    }
    icon.dots = exampleDots(icon);
  }
  return icon;
}
