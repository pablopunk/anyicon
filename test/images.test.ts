import { describe, expect, it } from "vitest";
import { MAX_IMAGES, readImages } from "../server/api";

const png = { data: "iVBORw0KGgo=", mimeType: "image/png" };

describe("readImages", () => {
  it("passes no images through as none", () => expect(readImages(undefined)).toEqual([]));
  it("keeps valid images as model image parts", () => expect(readImages([png])).toEqual([{ type: "image", ...png }]));
  it("rejects other types, bad base64 and too many", () => {
    expect(() => readImages([{ data: png.data, mimeType: "image/svg+xml" }])).toThrow(/PNG/);
    expect(() => readImages([{ data: "data:image/png;base64,xx", mimeType: "image/png" }])).toThrow(/unreadable/);
    expect(() => readImages(Array(MAX_IMAGES + 1).fill(png))).toThrow(/at most/);
    expect(() => readImages("nope")).toThrow();
  });
});
