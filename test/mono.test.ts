import { describe, expect, it } from "vitest";
import { ellipse } from "../src/icon/geometry";
import { blankIcon, type Icon, type Shape } from "../src/icon/model";
import { iconSvg } from "../src/icon/render";
import { svgPixels } from "../server/raster";

/** A speaker: a box, a woofer with a cap and a tweeter, the cones in their own color. */
export function speaker(style: string, mono: boolean): Icon {
  const shapes: Shape[] = [
    { id: "box", op: "add", corners: [{ x: 7, y: 3 }, { x: 25, y: 3 }, { x: 25, y: 29 }, { x: 7, y: 29 }] },
    { id: "woofer", op: "add", corners: ellipse(16, 20, 6, 6), color: "#333344", ...(mono && { mono: "hole" as const }) },
    { id: "cap", op: "add", corners: ellipse(16, 20, 2.2, 2.2), color: "#556677" },
    { id: "tweeter", op: "add", corners: ellipse(16, 9, 3, 3), color: "#333344", ...(mono && { mono: "hole" as const }) },
  ];
  return { ...blankIcon("Speaker"), style, shapes };
}

const alphaAt = (icon: Icon, size: number, x: number, y: number) => {
  const svg = iconSvg(icon, { size, shape: "none", color: "#000000", markScale: 1 });
  return svgPixels(svg, size).data[(Math.round((y / 32) * size) * size + Math.round((x / 32) * size)) * 4 + 3]!;
};

describe("one-color drawings", () => {
  it("fill every shape solid by default", () => {
    expect(alphaAt(speaker("solid-emblem", false), 64, 16, 17)).toBe(255);
    expect(alphaAt(speaker("solid-emblem", false), 64, 16, 9)).toBe(255);
  });

  it("knock out shapes marked as holes, and fill again on top of them", () => {
    const icon = speaker("solid-emblem", true);
    expect(alphaAt(icon, 64, 16, 15.5)).toBe(0); // woofer ring
    expect(alphaAt(icon, 64, 16, 20)).toBe(255); // cap
    expect(alphaAt(icon, 64, 16, 9)).toBe(0); // tweeter
    expect(alphaAt(icon, 64, 9, 5)).toBe(255); // box
  });

  it("leave hidden shapes out", () => {
    const icon = speaker("solid-emblem", false);
    icon.shapes.push({ id: "spark", op: "add", corners: ellipse(29, 3, 2, 2), mono: "hide" });
    expect(alphaAt(icon, 64, 29.5, 2)).toBe(0);
  });

  it("keep the colored drawing as it was", () => {
    const plain = speaker("solid-emblem", false);
    const marked = speaker("solid-emblem", true);
    expect(iconSvg(marked, { size: 64 }).replace(/ai[0-9a-z]+/g, "")).toBe(iconSvg(plain, { size: 64 }).replace(/ai[0-9a-z]+/g, ""));
  });
});

describe("gaps between overlapping pieces", () => {
  const rect = (id: string, x: number, y: number, gap: boolean): Shape => ({
    id, op: "add", corners: [{ x, y }, { x: x + 14, y }, { x: x + 14, y: y + 10 }, { x, y: y + 10 }], ...(gap && { mono: "gap" as const }),
  });
  const windows = (style: string, gap: boolean): Icon => ({ ...blankIcon("Windows"), style, shapes: [rect("back", 5, 5, false), rect("front", 12, 13, gap)] });

  it("cut a thin outline around a gap shape into what is behind it, in one color only", () => {
    // Just outside the front window's grown top edge (y 13 - 1.15), inside the back window.
    expect(alphaAt(windows("solid-emblem", false), 128, 15, 11.6)).toBe(255);
    expect(alphaAt(windows("solid-emblem", true), 128, 15, 11.6)).toBeLessThan(60);
    // Both windows stay solid away from the gap.
    expect(alphaAt(windows("solid-emblem", true), 128, 8, 8)).toBe(255);
    expect(alphaAt(windows("solid-emblem", true), 128, 20, 18)).toBe(255);
    // The colored icon is the same with or without it.
    const colored = (gap: boolean) => Buffer.from(svgPixels(iconSvg(windows("solid-emblem", gap), { size: 64 }), 64).data).toString("base64");
    expect(colored(true)).toBe(colored(false));
  });
});
