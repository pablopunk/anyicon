/**
 * Styles. A style draws a mark from the icon's geometry and brings a skill with its design rules. Tiles, exports and
 * previews are shared; a new style only adds a file here and a skill in `skills/`.
 */
import type { Finish, Icon, Mark } from "../model";
import { mosaic } from "./mosaic";
import { dotted } from "./dotted";
import { dottedEmblem, solidEmblem } from "./emblem";

export type MarkPaint = {
  color: string;
  accent: string;
  finish: Finish;
  /** Prefix for SVG ids, unique per drawing so several SVGs can live in one page. */
  id: string;
  /** One color for every dot, ignoring per-dot colors (templates, monochrome sources). */
  uniform?: boolean;
  /** The mark's size on screen in pixels, when known: styles drop detail that would blur. */
  pixels?: number;
  /** Mark width as a fraction of the tile, for styles that extend to its edges. */
  tileScale?: number;
};

/** SVG for a mark in its own `box` units: `defs` go in `<defs>`, `body` is drawn. */
export type MarkSvg = { defs: string; body: string };

export type Style = {
  id: string;
  name: string;
  /** One line for the model and the UI. */
  summary: string;
  /** The skill with this style's design rules. */
  skill: string;
  finishes: readonly Finish[];
  renderMark(mark: Mark, paint: MarkPaint, icon: Icon): MarkSvg;
};

export const STYLES: Record<string, Style> = { [dotted.id]: dotted, [solidEmblem.id]: solidEmblem, [dottedEmblem.id]: dottedEmblem, [mosaic.id]: mosaic };

export function styleOf(icon: Pick<Icon, "style">): Style {
  return STYLES[icon.style] ?? dotted;
}
