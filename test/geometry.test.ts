import { describe, expect, it } from "vitest";
import { angleOf, edgeAngles, fillShapes, fillSpan, outlineFromSteps, slantForAngle } from "../src/icon/geometry";
import { blankIcon } from "../src/icon/model";
import { iconSvg } from "../src/icon/render";

/** The dot bolt's outline, derived from its edge slopes and proportions (the brand's dot-bolt.mjs). */
function boltCorners(box: number) {
  const DOT = 2.5;
  const LEFT = 22 / 34, RIGHT = 19 / 21, TAIL = 5 / 22;
  const height = box - DOT;
  const notch = (25 / 65) * height, shoulder = (39 / 65) * height;
  const shoulderLeft = -LEFT * shoulder;
  const tailLeft = shoulderLeft + (20.5 / 65) * height;
  const tip = tailLeft - TAIL * (height - shoulder);
  const corners = [
    [0, 0], [0.432 * height, 0], [0.432 * height - RIGHT * notch, notch],
    [tip + 1.75 + RIGHT * (height - notch), notch], [tip + 1.75, height], [tip, height],
    [tailLeft, shoulder], [shoulderLeft, shoulder],
  ];
  const xs = corners.map(([x]) => x as number);
  const shift = (box - Math.min(...xs) - Math.max(...xs)) / 2;
  return corners.map(([x, y]) => ({ x: (x as number) + shift, y: (y as number) + DOT / 2 }));
}

describe("row fill", () => {
  it("rebuilds the bolt without holes", () => {
    const dots = fillShapes({ grid: { pitch: 3, slant: 0, x: 0, y: 2.5 }, dot: 2.5 }, [
      { id: "bolt", op: "add", corners: boltCorners(32) },
    ]);
    const rows = new Map<number, number>();
    for (const dot of dots) rows.set(dot.y, (rows.get(dot.y) ?? 0) + 1);
    expect(dots).toHaveLength(39);
    expect([...rows.values()]).toEqual([4, 4, 4, 4, 7, 7, 3, 3, 2, 1]);
    expect(Math.min(...dots.map((d) => d.r))).toBeGreaterThan(0.45);
  });

  it("never leaves a hole in a row", () => {
    for (let width = 0; width <= 30; width += 0.01) {
      const dots = fillSpan(0, width, 0, 3, 2.5);
      for (let i = 1; i < dots.length; i++) {
        const gap = dots[i]!.x - dots[i - 1]!.x - dots[i]!.r - dots[i - 1]!.r;
        expect(gap).toBeLessThanOrEqual(2.5 / 2 + 1e-6); // the old fill left gaps of almost a whole dot
      }
    }
  });

  it("measures the bolt's angles", () => {
    const angles = edgeAngles(boltCorners(32));
    expect(angles).toContain(57.1);
    expect(angles.filter((a) => Math.abs(a - 47.9) < 0.2)).toHaveLength(2);
    expect(angles).toContain(77.2);
  });

  it("builds outlines from edge angles", () => {
    const corners = outlineFromSteps({ x: 10, y: 2 }, [
      { angle: 0, length: 10 },
      { angle: 240, toY: 20 },
      { angle: 180, meetAngle: 57 },
    ]);
    expect(corners).toHaveLength(4);
    expect(angleOf(corners[3]!, corners[0]!)).toBeCloseTo(57, 2);
    expect(slantForAngle(3, 57)).toBeCloseTo(-1.948, 2);
  });

  it("cuts holes", () => {
    const square = [{ x: 4, y: 4 }, { x: 28, y: 4 }, { x: 28, y: 28 }, { x: 4, y: 28 }];
    const hole = [{ x: 12, y: 12 }, { x: 20, y: 12 }, { x: 20, y: 20 }, { x: 12, y: 20 }];
    const grid = { pitch: 3, slant: 0, x: 0, y: 5.5 };
    const full = fillShapes({ grid, dot: 2.5 }, [{ id: "a", op: "add", corners: square }]);
    const holed = fillShapes({ grid, dot: 2.5 }, [
      { id: "a", op: "add", corners: square },
      { id: "b", op: "cut", corners: hole },
    ]);
    expect(holed.length).toBeLessThan(full.length);
    expect(holed.some((d) => d.x > 13 && d.x < 19 && d.y > 13 && d.y < 19)).toBe(false);
  });
});

describe("render", () => {
  it("draws a tile with the mark", () => {
    const icon = { ...blankIcon(), dots: [{ x: 16, y: 16, r: 1.25 }] };
    const svg = iconSvg(icon, { size: 128 });
    expect(svg).toContain("<svg");
    expect(svg).toContain("clipPath");
    expect(iconSvg(icon, { shape: "none", color: "#000" })).toContain('fill="#000"');
  });
});

describe("curves in outlines", () => {
  it("bend toward the curve point and end where they were asked to", () => {
    const corners = outlineFromSteps({ x: 0, y: 10 }, [{ curve: { x: 5, y: 0 }, to: { x: 10, y: 10 } }]);
    expect(corners[0]).toEqual({ x: 0, y: 10 });
    expect(corners.at(-1)).toEqual({ x: 10, y: 10 });
    expect(corners.length).toBeGreaterThan(10);
    // The middle of a quadratic curve is halfway to its control point: y = 5.
    const top = Math.min(...corners.map((c) => c.y));
    expect(top).toBeCloseTo(5, 0);
  });
});

describe("shape colors", () => {
  it("color the dots inside a shape, last shape on top", async () => {
    const { fillShapes, shapeColors } = await import("../src/icon/geometry");
    const square = (x: number, color?: string) => ({ id: `s${x}`, op: "add" as const, corners: [{ x, y: 4 }, { x: x + 12, y: 4 }, { x: x + 12, y: 28 }, { x, y: 28 }], ...(color && { color }) });
    const mark = { grid: { pitch: 3, slant: 0, x: 2.5, y: 2.5 }, dot: 2 };
    const dots = fillShapes(mark, [square(4), square(16, "#ff0000")]);
    expect(dots.filter((d) => d.x < 15).every((d) => !d.color)).toBe(true);
    expect(dots.filter((d) => d.x > 17).every((d) => d.color === "#ff0000")).toBe(true);
    const back = shapeColors(dots, [square(4), square(16)], "s16");
    expect(back.some((d) => d.color)).toBe(false);
  });
});
