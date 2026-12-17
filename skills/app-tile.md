---
name: app-tile
description: How to build the app icon tile behind the mark (glass look, corner dot field, colors, small-size behavior).
---

# The app tile

The app icon is the mark on a tile. `set_tile` and `set_finish` control it; exports adapt the tile per platform.

## The glass look (default)
- **Tile**: dark, rounded, with a subtle light rim (`rim: true`). A gentle gradient from a slightly lighter top-left to
  a deep bottom-right (`from` → `to`).
- **Light**: a warm glow behind the mark (`glow`), brightest near the mark and fading into the background.
- **Texture**: Keep `corner_dots: true` across all three styles unless the user requests a plain background. The dot field
  fills the edges, strongest at top left and bottom right, and fades toward the center.
- **Mark**: `set_finish glass` makes each dot a small glass bead with a pale highlight (`accent`) at its top left.
- **Scale**: the mark's box takes about 0.6 of the tile (`scale`). Larger marks feel cramped once a platform masks the
  tile; smaller ones vanish at 16 px.

## Small sizes
At 16–32 px the outline must stay clear and the texture recedes: the renderer fades the corner dots and sheen below
~128 px and switches to the small mark when the mark is smaller than `smallBelow` px. Always check `preview kinds:
["tile"]` at 16 and 32 and on both light and dark desktops.

## Color
Keep contrast between mark and tile high (a light mark on a dark tile, or the reverse). One hue family for tile and
glow, one accent for highlights. A reference palette that works: espresso `#20170F`, glow `#75431C`, amber `#F8AF59`,
pale highlight `#FFF7D3`. Pick a palette that fits the user's app; don't copy this one by default when they ask for
something else.

## Flat alternative
When asked for a plain background: `set_finish flat`, `glow: null`, `corner_dots: false`, `rim: false`, and equal `from`/`to` colors.
