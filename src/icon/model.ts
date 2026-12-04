/** The icon document: one geometry that every preview and export is drawn from. Plain JSON, no classes. */

export type Point = { x: number; y: number };
/** A dot. `color` overrides the mark color for this dot (#hex); without it the dot takes the mark color. */
export type Dot = { x: number; y: number; r: number; color?: string };
/** Rows are `pitch` apart starting at `y`; each row starts `slant` further right than the one above. */
export type Grid = { pitch: number; slant: number; x: number; y: number };
/** A straight-edged outline. `cut` shapes punch holes in the `add` shapes. */
export type Shape = { id: string; op: "add" | "cut"; corners: Point[] };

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
  /** A faint dot field in two opposite corners that fades toward the center. */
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
  shapes: Shape[];
  /** The simplified mark used when the mark is drawn smaller than `smallBelow` pixels. */
  small: Mark | null;
  smallBelow: number;
  colors: Colors;
  finish: Finish;
  tile: Tile;
  /** Edge angles the icon is built from, in degrees (0 flat, 90 upright); lines snap to them. */
  angles: number[];
};

export const PALETTE = {
  espresso: "#20170F",
  glow: "#75431C",
  amber: "#F8AF59",
  pale: "#FFF7D3",
  gold: "#F5B400",
} as const;

export function blankIcon(name = "Untitled"): Icon {
  return {
    version: 1,
    name,
    style: "dotted",
    box: 32,
    grid: { pitch: 3, slant: 0, x: 2.5, y: 2.5 },
    dot: 2, // a third of the pitch left open: dots, not beads
    dots: [],
    shapes: [],
    small: null,
    smallBelow: 24,
    colors: { mark: PALETTE.amber, accent: PALETTE.pale, menubar: PALETTE.gold },
    finish: "glass",
    tile: {
      shape: "squircle",
      from: "#3A2419",
      to: PALETTE.espresso,
      glow: PALETTE.glow,
      rim: true,
      cornerDots: true,
      scale: 0.62,
    },
    angles: [],
  };
}

/** The mark to draw at `pixels` (the mark's own size on screen, not the tile's). */
export function markFor(icon: Icon, pixels: number | undefined, variant: "auto" | "full" | "small" = "auto"): Mark {
  if (variant === "full" || !icon.small || icon.small.dots.length === 0) return icon;
  if (variant === "small") return icon.small;
  return pixels !== undefined && pixels < icon.smallBelow ? icon.small : icon;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
export const isColor = (value: unknown): value is string => typeof value === "string" && HEX.test(value);
