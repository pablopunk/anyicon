import { describe, expect, it } from "vitest";
import { svgPixels } from "../server/raster";
import { hasMark } from "../src/icon/model";
import { iconSvg } from "../src/icon/render";
import { boltSample } from "../src/icon/samples";
import { STYLES } from "../src/icon/styles/index";

describe("the style picker's sample bolt", () => {
  it("is the dotted bolt recipe", () => {
    expect(boltSample("dotted").dots).toHaveLength(40);
  });

  it.each(Object.keys(STYLES))("draws in %s, the same outline every time", (style) => {
    const icon = boltSample(style);
    expect(icon.style).toBe(style);
    expect(icon.shapes).toEqual(boltSample("dotted").shapes);
    expect(hasMark(icon)).toBe(true);
    const { data } = svgPixels(iconSvg(icon, { size: 36, shape: "none" }), 36);
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 128) opaque++;
    expect(opaque).toBeGreaterThan(80);
  });
});
