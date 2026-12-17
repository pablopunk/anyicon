/** Regenerate the four README rows with pnpm exec tsx assets/examples.ts. */
import { writeFileSync } from "node:fs";
import { svgPng } from "../server/raster";
import { EXAMPLE_NAMES, styleExample } from "../src/icon/examples";
import { iconSvg } from "../src/icon/render";
import { STYLES } from "../src/icon/styles";

const size = 256;
const stride = size + 16;
const width = stride * EXAMPLE_NAMES.length - 16;
for (const style of Object.keys(STYLES)) {
  const tiles = EXAMPLE_NAMES.map((name, i) => iconSvg(styleExample(name, style), { size }).replace("<svg ", `<svg x="${i * stride}" `));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${size}">${tiles.join("")}</svg>`;
  writeFileSync(new URL(`./${style}.png`, import.meta.url), svgPng(svg, width));
}
