import { describe, expect, it } from "vitest";
import { readSkill } from "../server/skills";
import { svgPixels, type Pixels } from "../server/raster";
import { ellipse } from "../src/icon/geometry";
import { GLYPHS, blankIcon, hasMark, type Icon } from "../src/icon/model";
import { mosaicExample, MOSAIC_NAMES } from "../src/icon/mosaic-examples";
import { iconSvg, markSourceSvg } from "../src/icon/render";
import { styleOf } from "../src/icon/styles";

const cells = (svg: string) => (svg.match(/<path fill="[^"]+" d="[^"]+"/g) ?? []).join("").match(/M/g)?.length ?? 0;
const pixel = ({ width, data }: Pixels, x: number, y: number) => {
  const at = (y * width + x) * 4;
  return [data[at]!, data[at + 1]!, data[at + 2]!, data[at + 3]!] as const;
};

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

function neonDisco(): Icon {
  const icon = blankIcon("Neon Disco", "mosaic");
  icon.tile = { ...icon.tile, shape: "circle", from: "#2c1852", to: "#10091f" };
  icon.colors = { ...icon.colors, mark: "#ff3bbf", accent: "#b1adff" };
  icon.mosaic = { cells: 32, glyphs: "squares" };
  const outline = ellipse(16, 16, 11, 11);
  icon.shapes = [
    { id: "orb", op: "add", corners: outline },
    { id: "cyan", op: "add", color: "#25f4ff", corners: [...outline.slice(36), ...outline.slice(0, 13)] },
  ];
  return icon;
}

describe("Mosaic", () => {
  it("ships its design skill with all Mosaic examples", async () => {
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
    expect(tile).toContain("<pattern ");
    expect(markSourceSvg(icon, "full")).toContain('fill="currentColor"');
    const template = iconSvg(icon, { size: 16, shape: "none", color: "#ffffff" });
    expect(template).not.toContain(icon.colors.mark);
    const { data } = svgPixels(template, 16);
    expect(data[3]).toBe(0);
    expect(data.filter((a, i) => i % 4 === 3 && a > 100).length).toBeGreaterThan(15);
  });

  it("runs the glass through an inset tile and keeps the separate exports clear of its paper texture", () => {
    const icon = blankIcon("Paper", "mosaic");
    const options = { size: 128, inset: 0.8, markScale: 0.4 } as const;
    const image = svgPixels(iconSvg(icon, options), 128);
    const paper = svgPixels(iconSvg(icon, { ...options, layer: "background" }), 128);
    expect(pixel(image, 0, 0)[3]).toBe(0);
    expect(pixel(image, 32, 32)).not.toEqual(pixel(paper, 32, 32));
    const mark = svgPixels(iconSvg(icon, { ...options, layer: "mark" }), 128);
    expect(mark.data.every((byte) => byte === 0)).toBe(true);
    icon.tile.cornerDots = false;
    expect(svgPixels(iconSvg(icon, options), 128).data).toEqual(paper.data);
  });

  it("uses round beads across the field with a modest increase in diameter for the subject", () => {
    const icon = disc();
    icon.mosaic = { cells: 32 };
    const image = svgPixels(iconSvg(icon, { size: 512 }), 512);
    const paper = svgPixels(iconSvg(icon, { size: 512, layer: "background" }), 512);
    const y = 264;
    const countBead = (cx: number, row: number) => {
      let width = 0;
      for (let x = cx - 8; x < cx + 8; x++) {
        const [r, g, b] = pixel(image, x, row);
        const [pr, pg, pb] = pixel(paper, x, row);
        if (Math.max(Math.abs(r - pr), Math.abs(g - pg), Math.abs(b - pb)) > 8) width++;
      }
      return width;
    };
    const backgroundWidth = countBead(40, y);
    const subjectWidth = countBead(264, y);
    expect(backgroundWidth).toBeGreaterThan(7);
    expect(subjectWidth).toBeGreaterThan(backgroundWidth);
    expect(subjectWidth / backgroundWidth).toBeLessThan(1.5);
    expect(countBead(264, y - 5)).toBeLessThan(subjectWidth);
  });

  it("handles local paper, subsequent ink, and through cuts in order", () => {
    const icon = disc();
    const body = icon.shapes[0]!;
    const center = () => pixel(svgPixels(iconSvg(icon, { size: 64, layer: "mark" }), 64), 32, 32);
    icon.shapes.push({ ...body, id: "paper", tone: 0 });
    expect(cells(markSourceSvg(icon, "full"))).toBe(0);
    expect(center()[3]).toBe(0);
    icon.shapes.push({ ...body, id: "ink", color: "#123456" });
    const [r, g, b, a] = center();
    expect(a).toBeGreaterThan(120);
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r);
    icon.shapes.unshift({ ...body, id: "hole", op: "cut" });
    expect(cells(markSourceSvg(icon, "full"))).toBe(0);
    expect(center()[3]).toBe(0);
  });

  it.each([16, 32, 64])("keeps the round tile and both neon colors readable at %i px", (size) => {
    const svg = iconSvg(neonDisco(), { size });
    const pixels = svgPixels(svg, size);
    const y = size / 2;
    const [r, g] = pixel(pixels, size / 4, y);
    const [cr, cg, cb] = pixel(pixels, (3 * size) / 4, y);
    const [pr, pg, pb, pa] = pixel(pixels, size / 2, 1);
    expect(pixel(pixels, 0, 0)[3]).toBe(0);
    expect(pa).toBe(255);
    expect(pb).toBeGreaterThan(pr);
    expect(pr).toBeGreaterThan(pg);
    expect(r - g).toBeGreaterThan(50);
    expect(cg - cr).toBeGreaterThan(40);
    expect(cb - cr).toBeGreaterThan(50);
    expect(svg.includes("<pattern ")).toBe(size === 64);
  });

  it("shades inside a bead and blends the colors across its neighbors", () => {
    const image = svgPixels(iconSvg(neonDisco(), { size: 256 }), 256);
    const [top] = pixel(image, 106, 106);
    const [bottom] = pixel(image, 109, 109);
    expect(top - bottom).toBeGreaterThanOrEqual(8);
    expect(pixel(image, 124, 132)[1]).toBeGreaterThan(pixel(image, 116, 132)[1]);
    expect(pixel(image, 132, 132)[0]).toBeGreaterThan(pixel(image, 140, 132)[0]);
  });

  it.each([16, 32, 64, 512])("renders the Neon Disco gradient on a centered circle at %i px", (size) => {
    const icon = mosaicExample("neon-disco");
    const image = svgPixels(iconSvg(icon, { size, layer: "mark" }), size);
    const radius = (size * 11 * icon.tile.scale) / icon.box;
    const middle = Math.floor(size / 2);
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    const reaches = directions.map(([dx, dy]) => {
      let reach = 0;
      for (let i = 0; i < middle; i++) {
        if (pixel(image, middle + i * dx, middle + i * dy)[3] > 45) reach = i;
      }
      return reach;
    });
    const tolerance = Math.max(1, size / 56);
    expect(Math.max(...reaches) - Math.min(...reaches)).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(Math.max(...reaches) - radius)).toBeLessThanOrEqual(tolerance + 1);
    const early = pixel(image, Math.floor(size * 0.3), Math.floor(size * 0.36));
    const late = pixel(image, Math.floor(size * 0.7), Math.floor(size * 0.64));
    expect(early[0]).toBeGreaterThan(early[2]);
    expect(late[2]).toBeGreaterThan(late[0]);
  });

  it("uses the same Neon Disco outline and colour gradient for flat tiles and glass beads", () => {
    const glass = mosaicExample("neon-disco");
    const tiles: Icon = { ...glass, mosaic: { ...glass.mosaic, surface: "tiles" } };
    const svg = (icon: Icon) => iconSvg(icon, { size: 512 });
    expect(svg(glass)).toContain("<pattern ");
    expect(svg(tiles)).not.toContain("<pattern ");
    expect(markSourceSvg(tiles, "full")).toBe(markSourceSvg(glass, "full"));
    for (const icon of [tiles, glass]) {
      const pixels = svgPixels(svg(icon), 512);
      const [warmRed, , warmBlue] = pixel(pixels, 153, 184);
      const [coolRed, , coolBlue] = pixel(pixels, 358, 327);
      expect(warmRed).toBeGreaterThan(warmBlue);
      expect(coolBlue).toBeGreaterThan(coolRed);
    }
  });

  it("uses saved dot colors when there are no outlines", () => {
    const icon = neonDisco();
    icon.shapes = [];
    icon.dots = [
      { x: 10, y: 16, r: 3, color: "#fd5" },
      { x: 22, y: 16, r: 3, color: "#85ff3980" },
    ];
    const pixels = svgPixels(iconSvg(icon, { size: 64, shape: "none" }), 64);
    const [r, g, b, a] = pixel(pixels, 20, 32);
    const [, green, blue, alpha] = pixel(pixels, 44, 32);
    expect(Math.min(r, g) - b).toBeGreaterThan(50);
    expect(a).toBeGreaterThan(120);
    expect(green - blue).toBeGreaterThan(50);
    expect(alpha).toBeGreaterThan(45);
    expect(alpha).toBeLessThan(a * 0.8);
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
    const colored = GLYPHS.map((glyphs) => {
      icon.mosaic = { glyphs };
      return svgPixels(iconSvg(icon, { size: 128 }), 128).data;
    });
    expect(new Set(colored.map((data) => Buffer.from(data).toString("base64"))).size).toBe(GLYPHS.length);
  });
});
