import { describe, expect, it } from "vitest";
import { readSkill } from "../server/skills";
import { svgPixels } from "../server/raster";
import { GLYPHS, blankIcon, hasMark, type Icon } from "../src/icon/model";
import { mosaicExample, MOSAIC_NAMES } from "../src/icon/mosaic-examples";
import { iconSvg, markSourceSvg } from "../src/icon/render";
import { styleOf } from "../src/icon/styles";

const cells = (svg: string) => (svg.match(/<path fill="[^"]+" d="[^"]+"/g) ?? []).join("").match(/M/g)?.length ?? 0;
const disc = (): Icon => ({
  ...blankIcon("Disc", "mosaic"),
  shapes: [
    {
      id: "body",
      op: "add",
      corners: [
        { x: 4, y: 4 },
        { x: 28, y: 4 },
        { x: 28, y: 28 },
        { x: 4, y: 28 },
      ],
    },
  ],
});

describe("Mosaic", () => {
  it("ships its design skill with all six examples", async () => {
    const skill = await readSkill(styleOf(disc()).skill);
    for (const name of MOSAIC_NAMES) expect(skill).toContain(name);
  });

  it.each(MOSAIC_NAMES)("renders %s from editable outlines in color and as a transparent template", (name) => {
    const icon = mosaicExample(name);
    expect(icon.dots).toEqual([]);
    expect(hasMark(icon)).toBe(true);
    expect(new Set(icon.shapes.map((s) => s.id)).size).toBe(icon.shapes.length);
    const tile = iconSvg(icon, { size: 256 });
    expect(tile).not.toMatch(/NaN|Infinity/);
    expect(cells(tile)).toBe(48 ** 2);
    expect(cells(iconSvg(icon, { size: 64 }))).toBe(32 ** 2);
    expect(cells(iconSvg(icon, { size: 32 }))).toBe(32 ** 2);
    expect(markSourceSvg(icon, "full")).toContain('fill="currentColor"');
    const template = iconSvg(icon, { size: 16, shape: "none", color: "#ffffff" });
    expect(template).not.toContain(icon.colors.mark);
    const { data } = svgPixels(template, 16);
    expect(data[3]).toBe(0);
    expect(data.filter((a, i) => i % 4 === 3 && a > 100).length).toBeGreaterThan(15);
  });

  it("paints a single grid across the tile, omitting paper dots in mark-only layers", () => {
    const icon = disc();
    icon.mosaic = { cells: 36 };
    expect(cells(iconSvg(icon, { inset: 0.8, markScale: 0.4 }))).toBe(36 ** 2);
    expect(cells(iconSvg(icon, { layer: "mark" }))).toBeLessThan(36 ** 2);
    expect(cells(iconSvg(icon, { layer: "background" }))).toBe(0);
    icon.tile.cornerDots = false;
    expect(cells(iconSvg(icon))).toBeLessThan(36 ** 2);
  });

  it("handles local paper, subsequent ink, and through cuts in order", () => {
    const icon = disc();
    const body = icon.shapes[0]!;
    icon.shapes.push({ ...body, id: "paper", tone: 0 });
    expect(cells(markSourceSvg(icon, "full"))).toBe(0);
    icon.shapes.push({ ...body, id: "ink", color: "#123456" });
    expect(iconSvg(icon)).toContain("#123456");
    icon.shapes.unshift({ ...body, id: "hole", op: "cut" });
    expect(cells(markSourceSvg(icon, "full"))).toBe(0);
  });

  it("gives each glyph mode a reproducible drawing", () => {
    const icon = mosaicExample("cherry");
    const variants = GLYPHS.map((glyphs) => {
      icon.mosaic = { glyphs };
      const source = markSourceSvg(icon, "full");
      expect(markSourceSvg(icon, "full")).toBe(source);
      return source;
    });
    expect(new Set(variants).size).toBe(GLYPHS.length);
  });
});
