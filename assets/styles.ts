/** Regenerate the README comparison with pnpm exec tsx assets/styles.ts. */
import { readFileSync, writeFileSync } from "node:fs";
import { svgPng } from "../server/raster";
import { fitGrid } from "../src/icon/taper";
import { ellipse, insideShape, outlineDistance } from "../src/icon/geometry";
import type { Icon, Point, Shape } from "../src/icon/model";
import { iconSvg } from "../src/icon/render";
import { STYLES } from "../src/icon/styles";

const rocket: Icon = JSON.parse(readFileSync(new URL("./icon.json", import.meta.url), "utf8"));

const body = rocket.shapes.find((shape) => shape.id === "body")!;
const porthole = rocket.shapes.find((shape) => shape.id === "window")!;
const flame = rocket.shapes.find((shape) => shape.id === "flame")!;
const portCircle = (radius: number, count = 48) => ellipse(21.427, 10.871, radius, radius, count);

function classicRocket(style: string): Icon {
  const base = { ...rocket, style, tile: { ...rocket.tile, scale: 0.71 } };
  if (style === "dotted") {
    const grid = { pitch: 1.28, slant: 0, x: 16.15, y: 16.15 };
    const mark = { ...base, grid, dot: 1.05, tile: { ...base.tile, scale: 0.76 } };
    // Reserve the circular rim before tapering the hull grid against it.
    const ring = portCircle(3.05, 15).map((p) => ({ ...p, r: 0.53 }));
    const distance = (s: Shape, p: Point) => outlineDistance(s.corners, p) * (insideShape(s, p) ? 1 : -1);
    const dots = fitGrid({ ...mark, dots: ring }, (p) => Math.min(distance(body, p), -distance(porthole, p)), 0.19);
    const plume = fitGrid({ ...mark, dots: [] }, (p) => distance(flame, p), 0.19);
    return { ...mark, dots: [...dots, ...ring, ...plume] };
  }
  return {
    ...base,
    emblem: {
      ...rocket.emblem,
      rim: 0.48,
      radius: 0.36,
      shadow: 0.55,
      texture: style === "emblem" ? 0.77 : 0,
      textureDot: 0.75,
      textureAngle: -45,
      textureAlpha: [1, 0.94, 0.11, 0.03, 0.8, 0.08],
      textureShrink: 0.4,
      textureLight: 0.46,
    },
  };
}

function mosaicRocket(): Icon {
  // Follow the original hull from the left fin to the nose, then return along the lit panel.
  const c = body.corners;
  const light: Shape = {
    id: "light",
    op: "add",
    tone: 0.62,
    corners: [...c.slice(49), c[0]!, { x: 26.8, y: 4.7 }, { x: 21, y: 7.6 }, { x: 9.1, y: 19.2 }, c[33]!, c[48]!],
  };
  const fin: Shape = { id: "fin", op: "add", tone: 0.68, corners: c.slice(15, 31) };
  const port: Shape = { id: "port", op: "add", corners: portCircle(3.8) };
  return {
    ...rocket,
    style: "mosaic",
    finish: "flat",
    shapes: [body, light, fin, port, porthole, flame],
    colors: { ...rocket.colors, mark: "#FF8968" },
    tile: { ...rocket.tile, scale: 0.76, from: "#211942", to: "#211942", glow: null, rim: false },
  };
}

const size = 512;
const gap = 40;
const styles = Object.values(STYLES);
const width = styles.length * (size + gap) + gap;
const tiles = styles.map(({ id, name }, index) => {
  const icon = id === "mosaic" ? mosaicRocket() : classicRocket(id);
  const x = gap + index * (size + gap);
  return `<g transform="translate(${x} ${gap})">${iconSvg(icon, { size })}
    <text x="${size / 2}" y="${size + 58}" text-anchor="middle" font-family="Arial" font-size="30" fill="#ddd">${name.replaceAll("&", "&amp;")}</text>
  </g>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="650">
  <rect width="100%" height="100%" fill="#1c1c1e"/>${tiles.join("")}
</svg>`;
writeFileSync(new URL("./styles.png", import.meta.url), svgPng(svg, width));
