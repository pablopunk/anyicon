/** The icon document: one geometry that every preview and export is drawn from. Plain JSON, no classes. */

export const GLYPHS = ["mixed", "glyphs", "squares", "dots", "strokes"] as const;
export const MOSAIC_SURFACES = ["glass", "tiles"] as const;
export type Point = { x: number; y: number };
/** Linear gradient in mark units, with evenly spaced colors. Explicit shape and dot colors override it. */
export type MosaicGradient = { from: Point; to: Point; colors: string[] };
export type Mosaic = { cells: number; glyphs: (typeof GLYPHS)[number]; surface: (typeof MOSAIC_SURFACES)[number]; gradient?: MosaicGradient };

/** A dot. `color` overrides the mark color for this dot (#hex); without it the dot takes the mark color. */
export type Dot = { x: number; y: number; r: number; color?: string };
/** Rows are `pitch` apart starting at `y`; each row starts `slant` further right than the one above. */
export type Grid = { pitch: number; slant: number; x: number; y: number };
/**
 * An outline. `cut` shapes punch holes in the `add` shapes. An add shape may have its own `color` (#hex), and in the
 * emblem styles its own rim `edge`; without them it takes the mark's. `mono` says what the shape becomes in the
 * one-color drawings (menu bar and tray glyphs, monochrome and tinted layers), see `Mono`. Consecutive add shapes with
 * the same `solid` are the faces of one solid (a block's top and sides): in the emblem styles they are one body with
 * one rim around them all, and each face keeps its own color up to sharp seams. Mosaic uses tone (0–1) for ink coverage.
 */
export type Shape = { id: string; op: "add" | "cut"; corners: Point[]; tone?: number; color?: string; edge?: string; mono?: Mono; solid?: string };

/**
 * One-color drawings fill every add shape solid by default, so detail drawn in another color disappears into the
 * silhouette. "hole": the shape is knocked out of what is under it, in drawing order, so a later shape on top fills
 * again (a speaker cone as a ring, a dust cap inside it). "hide": left out of one-color drawings. "gap": the shape
 * stays solid but cuts a thin gap into what is behind it, so overlapping pieces (stacked windows, cards) stay apart.
 * Solids get that gap by themselves.
 */
export const MONO = ["hole", "hide", "gap"] as const;
export type Mono = (typeof MONO)[number];

/** A mark: dots in a `box`-unit square. `dot` is the full dot diameter. */
export type Mark = { box: number; grid: Grid; dot: number; dots: Dot[] };

export const FINISHES = ["flat", "gradient", "glass", "glow", "fade", "halftone"] as const;
export type Finish = (typeof FINISHES)[number];

export const TILE_SHAPES = ["squircle", "rounded", "circle", "square", "none"] as const;
export type TileShape = (typeof TILE_SHAPES)[number];

export type Tile = {
  shape: TileShape;
  /** Background gradient, top-left to bottom-right. Equal colors give a flat tile. */
  from: string;
  to: string;
  /** Warm light behind the mark; null for none. */
  glow: string | null;
  /** A thin light rim along the tile's edge. */
  rim: boolean;
  /** Faint background dots. Mosaic uses the same grid as the subject. */
  cornerDots: boolean;
  /** How much of the tile the mark's box takes, 0.3–0.95. */
  scale: number;
};

export type Colors = {
  /** The mark's main color. */
  mark: string;
  /** Highlight for gradient and glass finishes. */
  accent: string;
  /** The colored menu bar variant. Templates are always black or white. */
  menubar: string;
};

export type Icon = Mark & {
  version: 1;
  name: string;
  /** Style id, see `styles/`. */
  style: string;
  /** The person picked the style when starting the icon; the AI keeps it unless they ask for another. */
  stylePicked?: boolean;
  shapes: Shape[];
  /** The simplified mark used when the mark is drawn smaller than `smallBelow` pixels. */
  small: Mark | null;
  smallBelow: number;
  colors: Colors;
  finish: Finish;
  tile: Tile;
  /** Edge angles the icon is built from, in degrees (0 flat, 90 upright); lines snap to them. */
  angles: number[];
  /** Emblem settings set on this icon; `emblemOf` fills the rest from the style's preset and the defaults. */
  emblem?: Partial<Emblem>;
  mosaic?: Partial<Mosaic>;
};

/**
 * The "emblem" style: the shapes drawn solid, with a rim, a drop shadow and a fine dot texture inside. Lengths are
 * mark units (the full mark's box).
 */
export type Emblem = {
  /** Corner rounding: how far the shapes grow, with round corners, before the rim. */
  radius: number;
  /** Rim width around the body. 0 for none. */
  rim: number;
  /** The rim's main color; it lightens toward the accent at the top left. */
  edge: string;
  /** Drop shadow strength, 0–1. */
  shadow: number;
  /** Spacing of the dot texture inside the body. 0 for none. */
  texture: number;
  /** Texture dot diameter as a share of its spacing. */
  textureDot: number;
  /** The texture's alpha: 2–6 stops (0–1) spread evenly across the mark along `textureAngle`. */
  textureAlpha: number[];
  /** The direction the alpha stops (and the shrink) run, in degrees: 0 right, 90 up, -45 toward the bottom right. */
  textureAngle: number;
  /** How much the dots shrink along `textureAngle`, 0 (one size) to 1. */
  textureShrink: number;
  /** How much the texture follows the edges' light, 0–1: brighter inside edges that face the light, dimmer inside the
   * ones facing away. */
  textureLight: number;
};

export const EMBLEM_DEFAULTS: Emblem = {
  radius: 0.45,
  rim: 0.7,
  edge: "#E9B86A",
  shadow: 0.6,
  texture: 0.62,
  textureDot: 0.6,
  textureAlpha: [1, 0.25, 0.9, 0.15],
  textureAngle: -40,
  textureShrink: 0,
  textureLight: 0.8,
};

/**
 * The emblem family: one renderer, styles that differ only in their starting settings. "emblem" keeps its id (saved
 * icons use it) and is the dotted one; "solid-emblem" is the same badge without the texture.
 */
export const EMBLEM_PRESETS: Record<string, Partial<Emblem>> = {
  "solid-emblem": { texture: 0 },
  emblem: {},
};

export const isEmblem = (style: string) => style in EMBLEM_PRESETS;

/** The emblem settings in effect: defaults, then the style's preset, then what was set on this icon. */
export const emblemOf = (icon: Pick<Icon, "emblem" | "style">): Emblem => ({
  ...EMBLEM_DEFAULTS,
  ...EMBLEM_PRESETS[icon.style],
  ...icon.emblem,
});

/** Whether there is anything to draw yet: dots, or (for shape-drawn styles) an outline. */
export const hasMark = (icon: Icon): boolean => icon.dots.length > 0 || (icon.style !== "dotted" && icon.shapes.some((s) => s.op === "add"));

export const PALETTE = {
  espresso: "#20170F",
  glow: "#75431C",
  amber: "#F8AF59",
  pale: "#FFF7D3",
  gold: "#F5B400",
} as const;

export function blankIcon(name = "Untitled", style = "dotted"): Icon {
  const mosaic = style === "mosaic";
  return {
    version: 1,
    name,
    style,
    box: 32,
    grid: { pitch: 3, slant: 0, x: 2.5, y: 2.5 },
    dot: 2, // a third of the pitch left open: dots, not beads
    dots: [],
    shapes: [],
    small: null,
    smallBelow: 24,
    colors: { mark: mosaic ? "#c3bbff" : PALETTE.amber, accent: PALETTE.pale, menubar: PALETTE.gold },
    finish: mosaic ? "flat" : "glass",
    tile: {
      shape: "squircle",
      from: "#3A2419",
      to: PALETTE.espresso,
      glow: PALETTE.glow,
      rim: true,
      cornerDots: true,
      scale: 0.62,
      ...(mosaic && { from: "#242061", to: "#242061", glow: null, rim: false, scale: 0.95 }),
    },
    angles: [],
  };
}

/** The mark to draw at `pixels` (the mark's own size on screen, not the tile's). */
export function markFor(icon: Icon, pixels: number | undefined, variant: "auto" | "full" | "small" = "auto"): Mark {
  if (icon.style === "mosaic" && icon.shapes.length) return icon;
  if (variant === "full" || !icon.small || icon.small.dots.length === 0) return icon;
  if (variant === "small") return icon.small;
  return pixels !== undefined && pixels < icon.smallBelow ? icon.small : icon;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
export const isColor = (value: unknown): value is string => typeof value === "string" && HEX.test(value);
