import { describe, expect, it } from "vitest";
import { ellipse } from "../src/icon/geometry";
import { blankIcon, type Icon } from "../src/icon/model";
import { iconSvg } from "../src/icon/render";
import { extrude, isoRect, solidFaces } from "../src/icon/solid";
import { svgPixels } from "../server/raster";

const block = (): Icon => ({ ...blankIcon("Block"), style: "solid-emblem", shapes: solidFaces("a", isoRect(16, 12, 14, 14), 8, "#D9A066", "#FFF7D3") });

describe("solids", () => {
  it("extrude the front sides of an isometric top, not the back ones", () => {
    const top = isoRect(16, 16, 10, 10);
    const sides = extrude(top, 4);
    expect(sides).toHaveLength(2);
    // Each side hangs from the top's front corner (the lowest one).
    const front = top.reduce((a, b) => (b.y > a.y ? b : a));
    for (const side of sides) expect(side.corners.some((c) => c.x === front.x && c.y === front.y)).toBe(true);
    expect(sides.map((s) => Math.sign(s.facing)).sort()).toEqual([-1, 1]);
    // The same, wound the other way.
    expect(extrude([...top].reverse(), 4)).toHaveLength(2);
  });

  it("shade the top lightest and the right side darkest", () => {
    const [top, a, b] = solidFaces("a", isoRect(16, 16, 10, 10), 4, "#D9A066", "#FFF7D3");
    const right = a!.corners.some((c) => c.x > 20) ? a! : b!;
    const left = right === a ? b! : a!;
    const lum = (hex: string) => Number.parseInt(hex.slice(1, 3), 16) + Number.parseInt(hex.slice(3, 5), 16);
    expect(lum(top!.color!)).toBeGreaterThan(lum(left.color!));
    expect(lum(left.color!)).toBeGreaterThan(lum(right.color!));
  });

  it("give a cylinder half its outline as sides", () => {
    expect(extrude(ellipse(16, 16, 6, 3), 4).length).toBeGreaterThan(15);
  });

  it("draw the faces in their own colors", () => {
    const { data } = svgPixels(iconSvg(block(), { size: 128, shape: "none", markScale: 1 }), 128);
    const at = (x: number, y: number) => data.slice((y * 128 + x) * 4, (y * 128 + x) * 4 + 3);
    const sum = (p: Uint8Array) => p[0]! + p[1]! + p[2]!;
    // Top face center vs. right side, below the front-right edge.
    expect(sum(at(64, 48))).toBeGreaterThan(sum(at(90, 80)) + 60);
  });

  it("cut the seams as gaps in one-color drawings", () => {
    const size = 128;
    const { data } = svgPixels(iconSvg(block(), { size, shape: "none", color: "#000000", markScale: 1 }), size);
    // The front corner of the top, where the two sides meet below it.
    const front = isoRect(16, 12, 14, 14)[2]!;
    const alpha = (x: number, y: number) => data[(Math.round((y / 32) * size) * size + Math.round((x / 32) * size)) * 4 + 3]!;
    expect(alpha(front.x, front.y + 4)).toBeLessThan(80);
    expect(alpha(front.x + 3, front.y + 3)).toBe(255);
  });

  it("keep a curved side whole: no gaps inside a cylinder's side in one-color drawings", () => {
    const size = 128;
    const icon: Icon = { ...blankIcon("Coin"), style: "solid-emblem", shapes: solidFaces("c", ellipse(16, 14, 10, 5), 6, "#D9A066", "#FFF7D3") };
    const { data } = svgPixels(iconSvg(icon, { size, shape: "none", color: "#000000", markScale: 1 }), size);
    const alpha = (x: number, y: number) => data[(Math.round((y / 32) * size) * size + Math.round((x / 32) * size)) * 4 + 3]!;
    // Across the side, below the top's front edge (y 19), every pixel stays solid.
    for (let x = 8; x <= 24; x += 0.25) expect(alpha(x, 22)).toBe(255);
  });
});
