import { describe, expect, it } from "vitest";
import { renderPreviews } from "../server/preview";
import { svgPixels } from "../server/raster";
import { blankIcon, hasMark, type Icon } from "../src/icon/model";
import { iconSvg } from "../src/icon/render";
import { mix } from "../src/icon/styles/emblem";

function bolt(): Icon {
  const icon = blankIcon("Bolt");
  icon.style = "emblem";
  icon.shapes = [
    {
      id: "bolt",
      op: "add",
      corners: [
        { x: 16.3, y: 1.6 },
        { x: 26.8, y: 1.8 },
        { x: 17.1, y: 12.6 },
        { x: 27, y: 13.5 },
        { x: 13.8, y: 28.5 },
        { x: 15.9, y: 18.7 },
        { x: 5.4, y: 17.9 },
      ],
    },
  ];
  return icon;
}

const alphaAt = (svg: string, size: number, x: number, y: number) => svgPixels(svg, size).data[(y * size + x) * 4 + 3]!;

describe("the emblem style", () => {
  it("draws from the shapes, without dots", () => {
    const icon = bolt();
    expect(icon.dots).toHaveLength(0);
    expect(hasMark(icon)).toBe(true);
    expect(hasMark({ ...icon, style: "dotted" })).toBe(false);
    const svg = iconSvg(icon, { size: 256 });
    expect(svg).toContain("<circle"); // the texture
    // The bolt's body is opaque in the mark-only layer, the corner of the box is empty.
    const mark = iconSvg(icon, { size: 64, shape: "none" });
    expect(alphaAt(mark, 64, 36, 16)).toBe(255);
    expect(alphaAt(mark, 64, 2, 62)).toBe(0);
  });

  it("comes solid or dotted from the same settings", () => {
    const icon = bolt();
    expect(iconSvg({ ...icon, style: "solid-emblem" }, { size: 256 }).match(/<circle/g)?.length ?? 0).toBeLessThan(
      iconSvg(icon, { size: 256 }).match(/<circle/g)!.length,
    );
    expect(iconSvg({ ...icon, style: "solid-emblem" }, { size: 256, shape: "none" })).not.toContain("<circle");
    // A texture set on the icon wins over the style's preset.
    expect(iconSvg({ ...icon, style: "solid-emblem", emblem: { texture: 0.6 } }, { size: 256, shape: "none" })).toContain("<circle");
  });

  it("keeps staggered texture visible at intermediate sizes", () => {
    const svg = iconSvg(bolt(), { size: 64, shape: "none" });
    const rows = new Map<number, number>();
    for (const [, x, y] of svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)) {
      if (!rows.has(Number(y))) rows.set(Number(y), Number(x));
    }
    const starts = [...rows.values()];
    expect(starts.length).toBeGreaterThan(3);
    expect(starts[0]).not.toBe(starts[1]);
    expect(starts[0]).toBe(starts[2]);
  });

  it("drops the texture when its dots would blur, keeps the silhouette", () => {
    const icon = bolt();
    expect(iconSvg(icon, { size: 16, shape: "none" })).not.toContain("<circle");
    expect(iconSvg(icon, { size: 16, shape: "none", color: "#000000" })).toMatch(/<path[^>]*fill="#000000"/);
  });

  it("gives the texture its alpha from the stops, not from dot sizes", () => {
    const icon = bolt();
    icon.shapes = [{ id: "square", op: "add", corners: [{ x: 6, y: 6 }, { x: 26, y: 6 }, { x: 26, y: 26 }, { x: 6, y: 26 }] }];
    const middle = (alpha: number[]) => {
      icon.emblem = { textureAlpha: alpha, textureLight: 0 } as Icon["emblem"];
      const { data } = svgPixels(iconSvg(icon, { size: 320, shape: "none" }), 320);
      let sum = 0;
      for (let y = 120; y < 200; y++) for (let x = 120; x < 200; x++) for (let c = 0; c < 3; c++) sum += data[(y * 320 + x) * 4 + c]!;
      return sum / 6400;
    };
    expect(middle([1, 1]) - middle([0, 0])).toBeGreaterThan(10);
    const radii = new Set([...iconSvg(icon, { size: 320, shape: "none" }).matchAll(/<circle[^>]* r="([^"]+)"/g)].map((m) => m[1]));
    expect(radii.size).toBe(1);
  });

  it("punches holes with cut shapes", () => {
    const icon = bolt();
    icon.shapes = [
      { id: "outer", op: "add", corners: [{ x: 4, y: 4 }, { x: 28, y: 4 }, { x: 28, y: 28 }, { x: 4, y: 28 }] },
      { id: "hole", op: "cut", corners: [{ x: 12, y: 12 }, { x: 20, y: 12 }, { x: 20, y: 20 }, { x: 12, y: 20 }] },
    ];
    const mark = iconSvg(icon, { size: 64, shape: "none", color: "#000000" });
    expect(alphaAt(mark, 64, 32, 32)).toBe(0);
    expect(alphaAt(mark, 64, 14, 14)).toBe(255);
  });

  it("keeps its defs apart from the tile's", () => {
    const ids = [...iconSvg(bolt(), { size: 128 }).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("draws each shape color as its own body, ids still unique", () => {
    const icon = bolt();
    icon.style = "solid-emblem";
    icon.shapes = [
      { id: "trail", op: "add", color: "#6B3FA0", corners: [{ x: 2, y: 14 }, { x: 16, y: 14 }, { x: 16, y: 18 }, { x: 2, y: 18 }] },
      { id: "star", op: "add", color: "#E8B23A", corners: [{ x: 18, y: 8 }, { x: 28, y: 16 }, { x: 18, y: 24 }] },
    ];
    const svg = iconSvg(icon, { size: 128, shape: "none" });
    expect(svg).toContain("#6B3FA0");
    expect(svg).toContain("#E8B23A");
    const ids = [...iconSvg(icon, { size: 128 }).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    // The purple trail on the left is purple-ish (blue over green), the gold star on the right warm (red over blue).
    const { data } = svgPixels(svg, 128);
    const px = (x: number, y: number) => [...data.slice((y * 128 + x) * 4, (y * 128 + x) * 4 + 3)];
    const [r1, g1, b1] = px(28, 64);
    const [r2, , b2] = px(88, 64);
    expect(b1! > g1!).toBe(true);
    expect(r2! > b2!).toBe(true);
  });

  it("previews without errors", () => {
    expect(renderPreviews(bolt(), ["menubar", "tile", "construction"])).toHaveLength(3);
  });

  it("mixes colors", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("#fff", "#000", 0)).toBe("#ffffff");
  });
});
