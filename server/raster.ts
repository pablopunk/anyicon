/** Raster output: SVG → pixels with resvg, a small PNG encoder, and contact sheets for the model to look at. */
import { deflateSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";

export type Pixels = { width: number; height: number; data: Uint8Array };

export function svgPixels(svg: string, size: number): Pixels {
  const image = new Resvg(svg, { fitTo: { mode: "width", value: size }, font: { loadSystemFonts: false } }).render();
  const data = new Uint8Array(image.pixels);
  // resvg gives premultiplied alpha; everything here works with straight alpha.
  for (let at = 0; at < data.length; at += 4) {
    const alpha = data[at + 3] as number;
    if (alpha === 0 || alpha === 255) continue;
    for (let c = 0; c < 3; c++) data[at + c] = Math.min(255, Math.round(((data[at + c] as number) * 255) / alpha));
  }
  return { width: image.width, height: image.height, data };
}

export function svgPng(svg: string, size: number, opaque = false): Uint8Array {
  if (opaque) return encodePng(svgPixels(svg, size), true);
  return new Uint8Array(new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng());
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** RGBA, 8 bits per channel; `opaque` writes RGB with no alpha channel (iOS app icons must not have one). */
export function encodePng({ width, height, data }: Pixels, opaque = false): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, opaque ? 2 : 6, 0, 0, 0], 8);
  const channels = opaque ? 3 : 4;
  const raw = Buffer.alloc((width * channels + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * channels + 1) + 1;
    if (!opaque) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), row);
    else
      for (let x = 0; x < width; x++) raw.set(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3), row + x * 3);
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(raw, { level: 9 })),
      chunk("IEND", new Uint8Array()),
    ]),
  );
}

export function hexRgb(hex: string): [number, number, number] {
  let value = hex.replace("#", "");
  if (value.length === 3) value = [...value].map((c) => c + c).join("");
  return [0, 2, 4].map((at) => Number.parseInt(value.slice(at, at + 2), 16)) as [number, number, number];
}

/** One drawing on a sheet: its pixels, an integer zoom (nearest neighbor, so real pixels stay visible) and a backdrop. */
export type Cell = { pixels: Pixels; zoom: number; backdrop: string; pad?: number };

/** Lays cells out in rows on `background`; each cell sits on its own backdrop. */
export function sheet(rows: readonly (readonly Cell[])[], background = "#808080", gap = 12): Uint8Array {
  const boxes = rows.map((row) =>
    row.map((cell) => {
      const pad = cell.pad ?? 8;
      return { cell, w: cell.pixels.width * cell.zoom + 2 * pad, h: cell.pixels.height * cell.zoom + 2 * pad, pad };
    }),
  );
  const width = Math.max(...boxes.map((row) => row.reduce((sum, b) => sum + b.w + gap, gap)));
  const height = boxes.reduce((sum, row) => sum + Math.max(...row.map((b) => b.h)) + gap, gap);
  const data = new Uint8Array(width * height * 4);
  const fill = (x0: number, y0: number, w: number, h: number, color: string) => {
    const [r, g, b] = hexRgb(color);
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) data.set([r, g, b, 255], (y * width + x) * 4);
  };
  fill(0, 0, width, height, background);
  let top = gap;
  for (const row of boxes) {
    let left = gap;
    for (const { cell, w, h, pad } of row) {
      fill(left, top, w, h, cell.backdrop);
      const { pixels, zoom } = cell;
      for (let y = 0; y < pixels.height * zoom; y++) {
        for (let x = 0; x < pixels.width * zoom; x++) {
          const from = (Math.floor(y / zoom) * pixels.width + Math.floor(x / zoom)) * 4;
          const alpha = (pixels.data[from + 3] as number) / 255;
          if (alpha === 0) continue;
          const to = ((top + pad + y) * width + left + pad + x) * 4;
          for (let c = 0; c < 3; c++)
            data[to + c] = Math.round((pixels.data[from + c] as number) * alpha + (data[to + c] as number) * (1 - alpha));
        }
      }
      left += w + gap;
    }
    top += Math.max(...row.map((b) => b.h)) + gap;
  }
  return encodePng({ width, height, data });
}
