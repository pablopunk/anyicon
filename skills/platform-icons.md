---
name: platform-icons
description: What each platform needs from an app icon (macOS, Windows, iOS, Android adaptive, PWA/maskable, favicon, menu bar and tray) and what the export zip contains.
---

# Platform icon requirements

`export` writes all of these from one geometry. Use this to design for the constraints and to answer questions.

## macOS (`macos/`)
- `AppIcon.icns`: 16, 32, 64, 128, 256, 512, 1024 px including @2x (16 and 32 as classic RGB+mask entries, the rest PNG),
  plus `AppIcon.iconset/` with `icon_16x16.png` … `icon_512x512@2x.png` for `iconutil`.
- Apple's grid: the rounded tile is 824 × 824 inside the 1024 canvas, centered, with a soft drop shadow; the corners are
  transparent. The export does this; design the tile at full size.
- Big Sur+ style is a rounded-rect (continuous corner) tile; the mark should not touch its edge.

## Windows (`windows/`)
- `app.ico` with 16, 24, 32, 48, 64, 256 px (PNG-compressed entries, Windows Vista+), plus loose PNGs.
- Shown at 16 in title bars and lists, 24–32 in the taskbar, 48+ in Explorer. The small mark matters here.

## iOS / iPadOS (`ios/AppIcon.appiconset/`)
- One 1024 × 1024 **opaque square** (no transparency, no rounded corners: the system masks it). Plus dark (mark on a
  black square) and tinted (white mark on black, the system tints it) appearances for iOS 18+.
- Legacy sizes for older projects in `ios/legacy/` (20–180 px).
- Keep important detail away from the corners: the mask cuts about 20% of the corner area.

## Android (`android/`)
- Legacy launcher icons `mipmap-{m,h,xh,xxh,xxxh}dpi/ic_launcher.png` (48–192 px) and `ic_launcher_round.png`.
- **Adaptive icon** (API 26+): 108 × 108 dp layers. `ic_launcher_background` is the full-bleed tile;
  `ic_launcher_foreground` is the mark alone, transparent, kept inside the central **66 dp safe zone** (launchers mask
  to circles, squircles, teardrops and may parallax-shift the layers). `ic_launcher_monochrome` (Android 13 themed icons)
  is the mark in one color; the system tints it.
- `mipmap-anydpi-v26/ic_launcher.xml` ties the layers together. `playstore-512.png` for the store listing (full square,
  the store applies its own mask).

## Web and PWA (`web/`)
- `favicon.ico` (16, 32, 48), `favicon.svg` (scales, best in modern browsers), `favicon-16.png`, `favicon-32.png`.
- `apple-touch-icon.png` 180 × 180, opaque square.
- `icon-192.png`, `icon-512.png` (purpose "any", the tile with transparent corners) and `maskable-192/512.png` (purpose
  "maskable": full-bleed square with the mark inside the central **80% circle** safe zone), listed in
  `manifest.webmanifest`.
- Favicons render at 16 px in tabs: the small mark and a high-contrast tile carry them.

## Menu bar and tray (`menubar/`)
- **macOS**: `MenuBarIconTemplate.png` + `@2x` at 16 pt (and 18 pt in `18pt/`). Black on transparent; the "Template"
  suffix lets AppKit (`isTemplate = true`) tint it for light, dark and highlighted bars. Also white and colored
  variants for apps that keep their color.
- **Windows tray**: `.ico` at 16, 20, 24, 32, 40, 48 (100–300% scaling): a dark glyph for light taskbars, a white one for
  dark taskbars, and a colored one.
- **Linux tray**: 22 and 24 px (and @2x 44/48), dark, light and colored.
- The glyph is the mark alone, no tile. At 16 px it is the small mark: check `preview kinds: ["menubar"]`. Shapes marked
  `mono: "hole"` are knocked out of every one-color drawing (glyphs, Android monochrome, iOS tinted); shapes marked
  `mono: "gap"` cut a thin outline into what is behind them there, so overlapping pieces stay apart.

## Source (`source/`)
`mark.svg` and `mark-small.svg` (one path, `currentColor`), `tile.svg`, and `icon.json` (the full geometry).
