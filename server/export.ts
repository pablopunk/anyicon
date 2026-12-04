/** Every file an app needs, on every platform, from the one icon document. */
import { zipSync } from "fflate";
import type { Icon } from "../src/icon/model";
import { iconSvg, markSourceSvg, type RenderOptions } from "../src/icon/render";
import { encodePng, svgPixels, svgPng } from "./raster";

type Files = Record<string, Uint8Array>;

const text = (value: string) => new TextEncoder().encode(value);
const json = (value: unknown) => text(`${JSON.stringify(value, null, 2)}\n`);

export function encodeIco(images: readonly { size: number; png: Uint8Array }[]): Uint8Array {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const at = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return new Uint8Array(Buffer.concat([header, ...images.map(({ png }) => png)]));
}

/** Apple's RLE for `is32`/`il32`, written as literal runs only: valid and simple. */
function icnsRle(channel: Uint8Array): Buffer {
  const out: number[] = [];
  for (let at = 0; at < channel.length; at += 128) {
    const run = channel.subarray(at, Math.min(channel.length, at + 128));
    out.push(run.length - 1, ...run);
  }
  return Buffer.from(out);
}

/** 16 and 32 px as classic RGB + 8-bit mask (read everywhere); everything larger as PNG entries. */
export function encodeIcns(svgAt: (size: number) => string): Uint8Array {
  const entry = (kind: string, data: Uint8Array) => {
    const head = Buffer.alloc(8);
    head.write(kind, "latin1");
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  };
  const classic = (size: number, rgb: string, mask: string) => {
    const { data } = svgPixels(svgAt(size), size);
    const channels = [0, 1, 2].map((c) => icnsRle(data.filter((_, i) => i % 4 === c)));
    const alpha = data.filter((_, i) => i % 4 === 3);
    return [entry(rgb, Buffer.concat(channels)), entry(mask, alpha)];
  };
  const png = (kind: string, size: number) => entry(kind, svgPng(svgAt(size), size));
  const body = Buffer.concat([
    ...classic(16, "is32", "s8mk"),
    ...classic(32, "il32", "l8mk"),
    png("ic11", 32), // 16@2x
    png("ic12", 64), // 32@2x
    png("ic07", 128),
    png("ic13", 256), // 128@2x
    png("ic08", 256),
    png("ic14", 512), // 256@2x
    png("ic09", 512),
    png("ic10", 1024), // 512@2x
  ]);
  const head = Buffer.alloc(8);
  head.write("icns", "latin1");
  head.writeUInt32BE(body.length + 8, 4);
  return new Uint8Array(Buffer.concat([head, body]));
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "icon";

export function exportFiles(icon: Icon): Files {
  const files: Files = {};
  const render = (size: number, options: RenderOptions = {}) => svgPng(iconSvg(icon, { ...options, size }), size);

  // macOS: the tile at 824 of 1024 with a soft shadow, per Apple's grid.
  const mac = (size: number) => iconSvg(icon, { size, inset: 824 / 1024, shadow: true });
  files["macos/AppIcon.icns"] = encodeIcns(mac);
  for (const pt of [16, 32, 128, 256, 512])
    for (const scale of [1, 2]) {
      const px = pt * scale;
      files[`macos/AppIcon.iconset/icon_${pt}x${pt}${scale === 2 ? "@2x" : ""}.png`] = svgPng(mac(px), px);
    }

  // Windows: the full tile, no inset.
  const winSizes = [16, 24, 32, 48, 64, 256];
  files["windows/app.ico"] = encodeIco(winSizes.map((size) => ({ size, png: render(size) })));
  for (const size of [...winSizes, 512]) files[`windows/png/app-${size}.png`] = render(size);

  // iOS: opaque square; the system applies the mask. Dark and tinted appearances (iOS 18+).
  const ios = "ios/AppIcon.appiconset";
  files[`${ios}/AppIcon-1024.png`] = render(1024, { shape: "square", inset: 1 });
  files[`${ios}/AppIcon-1024-dark.png`] = svgPng(
    iconSvg({ ...icon, tile: { ...icon.tile, from: "#000000", to: "#000000", glow: null, cornerDots: false, rim: false } }, { size: 1024, shape: "square" }),
    1024,
  );
  files[`${ios}/AppIcon-1024-tinted.png`] = svgPng(
    iconSvg({ ...icon, tile: { ...icon.tile, from: "#000000", to: "#000000", glow: null, cornerDots: false, rim: false } }, { size: 1024, shape: "square", color: "#ffffff" }),
    1024,
  );
  files[`${ios}/Contents.json`] = json({
    images: [
      { filename: "AppIcon-1024.png", idiom: "universal", platform: "ios", size: "1024x1024" },
      { appearances: [{ appearance: "luminosity", value: "dark" }], filename: "AppIcon-1024-dark.png", idiom: "universal", platform: "ios", size: "1024x1024" },
      { appearances: [{ appearance: "luminosity", value: "tinted" }], filename: "AppIcon-1024-tinted.png", idiom: "universal", platform: "ios", size: "1024x1024" },
    ],
    info: { author: "anyicon", version: 1 },
  });
  for (const size of [20, 29, 40, 58, 60, 76, 80, 87, 120, 152, 167, 180])
    files[`ios/legacy/icon-${size}.png`] = render(size, { shape: "square" });

  // Android: legacy launcher icons, and adaptive layers on the 108 dp canvas (mark inside the 66 dp safe zone).
  const densities: [string, number][] = [["mdpi", 1], ["hdpi", 1.5], ["xhdpi", 2], ["xxhdpi", 3], ["xxxhdpi", 4]];
  const foreground = Math.min(icon.tile.scale, 0.62) * (72 / 108);
  for (const [name, scale] of densities) {
    const legacy = 48 * scale;
    const layer = 108 * scale;
    files[`android/mipmap-${name}/ic_launcher.png`] = render(legacy, { shape: "rounded", inset: 44 / 48 });
    files[`android/mipmap-${name}/ic_launcher_round.png`] = render(legacy, { shape: "circle", inset: 44 / 48 });
    files[`android/mipmap-${name}/ic_launcher_background.png`] = render(layer, { shape: "square", layer: "background" });
    files[`android/mipmap-${name}/ic_launcher_foreground.png`] = render(layer, { shape: "none", markScale: foreground });
    files[`android/mipmap-${name}/ic_launcher_monochrome.png`] = render(layer, { shape: "none", markScale: foreground, color: "#000000" });
  }
  files["android/mipmap-anydpi-v26/ic_launcher.xml"] = text(
    `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`,
  );
  files["android/mipmap-anydpi-v26/ic_launcher_round.xml"] = files["android/mipmap-anydpi-v26/ic_launcher.xml"];
  files["android/playstore-512.png"] = render(512, { shape: "square" });

  // Web: favicons, touch icon, PWA icons and maskable ones (mark inside the central 80% circle).
  files["web/favicon.ico"] = encodeIco([16, 32, 48].map((size) => ({ size, png: render(size) })));
  files["web/favicon.svg"] = text(iconSvg(icon, { size: 64 }));
  files["web/favicon-16.png"] = render(16);
  files["web/favicon-32.png"] = render(32);
  files["web/apple-touch-icon.png"] = render(180, { shape: "square" });
  for (const size of [192, 512]) {
    files[`web/icon-${size}.png`] = render(size);
    files[`web/maskable-${size}.png`] = render(size, { shape: "square", markScale: Math.min(icon.tile.scale, 0.56) });
  }
  files["web/manifest.webmanifest"] = json({
    name: icon.name,
    icons: [
      { src: "icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "favicon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  });

  // Menu bar and tray: the mark alone. macOS templates are black (the "Template" suffix lets AppKit tint them).
  const glyph = (px: number, color: string) => render(px, { shape: "none", color });
  for (const pt of [16, 18]) {
    const dir = pt === 16 ? "menubar/macos" : "menubar/macos/18pt";
    for (const scale of [1, 2]) {
      const at = scale === 2 ? "@2x" : "";
      files[`${dir}/MenuBarIconTemplate${at}.png`] = glyph(pt * scale, "#000000");
      files[`${dir}/MenuBarIcon-white${at}.png`] = glyph(pt * scale, "#ffffff");
      files[`${dir}/MenuBarIcon-color${at}.png`] = glyph(pt * scale, icon.colors.menubar);
    }
  }
  const traySizes = [16, 20, 24, 32, 40, 48];
  files["menubar/windows/tray-light-theme.ico"] = encodeIco(traySizes.map((size) => ({ size, png: glyph(size, "#000000") })));
  files["menubar/windows/tray-dark-theme.ico"] = encodeIco(traySizes.map((size) => ({ size, png: glyph(size, "#ffffff") })));
  files["menubar/windows/tray-color.ico"] = encodeIco(traySizes.map((size) => ({ size, png: glyph(size, icon.colors.menubar) })));
  for (const size of [22, 24, 44, 48]) {
    files[`menubar/linux/tray-${size}-dark.png`] = glyph(size, "#000000");
    files[`menubar/linux/tray-${size}-light.png`] = glyph(size, "#ffffff");
    files[`menubar/linux/tray-${size}-color.png`] = glyph(size, icon.colors.menubar);
  }

  // Source.
  files["source/mark.svg"] = text(markSourceSvg(icon, "full"));
  if (icon.small) files["source/mark-small.svg"] = text(markSourceSvg(icon, "small"));
  files["source/tile.svg"] = text(`${iconSvg(icon)}\n`);
  files["source/icon.json"] = json(icon);
  files["README.txt"] = text(readme(icon));
  return files;
}

function readme(icon: Icon): string {
  return `${icon.name} — made with anyicon

macos/      AppIcon.icns (16–1024 with @2x) and the matching AppIcon.iconset
windows/    app.ico (16, 24, 32, 48, 64, 256) and PNGs
ios/        AppIcon.appiconset (1024 any, dark, tinted) for Xcode; legacy sizes in ios/legacy
android/    mipmap-*/ launcher icons and adaptive layers (foreground, background, monochrome)
web/        favicon.ico/.svg/.png, apple-touch-icon, PWA icons, maskable icons, manifest.webmanifest
menubar/    macOS template images (black, AppKit tints them), white and colored; Windows tray .ico; Linux tray PNGs
source/     mark.svg, mark-small.svg, tile.svg, icon.json (reopen or edit the geometry)
`;
}

export function exportZip(icon: Icon): { name: string; zip: Uint8Array } {
  const name = slug(icon.name);
  const files = exportFiles(icon);
  const tree = Object.fromEntries(Object.entries(files).map(([path, data]) => [`${name}/${path}`, data]));
  return { name: `${name}-icons.zip`, zip: zipSync(tree, { level: 6 }) };
}

export { encodePng };
