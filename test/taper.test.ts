import { describe, expect, it } from "vitest";
import { ellipse, insideShape, outlineDistance, smallestGap } from "../src/icon/geometry";
import { blankIcon, type Shape } from "../src/icon/model";
import { orbitExample } from "../src/icon/orbit";
import { fitDots } from "../src/icon/taper";

describe("fitted dots", () => {
  it("keeps the interior grid, tapers at a crossing and respects a cut", () => {
    const mark = blankIcon();
    mark.grid = { x: 16, y: 16, pitch: 2, slant: 0 };
    mark.dot = 1.6;
    const disc: Shape = { id: "disc", op: "add", corners: ellipse(16, 16, 13, 13) };
    const band: Shape = { id: "band", op: "add", color: "#ff8800", corners: ellipse(16, 20, 15, 2.5) };
    const cut: Shape = { id: "cut", op: "cut", corners: ellipse(10, 10, 3, 3) };
    const dots = fitDots(mark, [disc, band, cut]);
    expect(dots.filter((d) => Math.abs(d.x - 16) < 2 && Math.abs(d.y - 14) < 2)).toEqual([{ x: 16, y: 14, r: 0.8 }]);
    expect(dots.some((d) => d.color === band.color && d.y === 20)).toBe(true);
    expect(dots.some((d) => !d.color && d.r < 0.8 && outlineDistance(band.corners, d) < 0.8)).toBe(true);
    expect(smallestGap(dots)).toBeGreaterThan(0.28);
    for (const dot of dots) {
      expect(insideShape(cut, dot)).toBe(false);
      expect(outlineDistance(cut.corners, dot)).toBeGreaterThanOrEqual(dot.r - 0.001);
      if (!dot.color) expect(insideShape(band, dot)).toBe(false);
    }
  });

  it("keeps the near ring in front of both hemispheres and trims the hidden arc", () => {
    const icon = orbitExample("emblem");
    expect(icon.shapes.slice(0, 3).map((s) => s.id)).toEqual(["south", "north", "ring"]);
    const ring = icon.shapes[2]!;
    expect(insideShape(ring, { x: 18, y: 20 })).toBe(true);
    expect(insideShape(ring, { x: 14, y: 12 })).toBe(false);
    expect(icon.dots).toHaveLength(314);
  });
});
