---
name: mosaic-icons
description: Design Mosaic app icons using a full grid of tiny geometric glyphs. Covers original marks, editable examples, ink density and small-size checks.
---

# Mosaic

One grid covers the whole tile. Tiny dots describe the paper. Larger circles, slashes, crosses, triangles and
squares build the subject. Squint at the preview. The subject should read from the change in density alone.

## Start

Keep the user's selected style. For a new Mosaic icon choose `set_style {"style":"mosaic"}` if needed.
Read `get_icon` before editing existing work. The default box is 32 units, the grid is 48 cells across the tile
and the finish is flat. Grid density is independent of the outline coordinates.

For a matching subject on an empty canvas, call `start_example` with the lowercase name and customize the
result. Each example consists of normal named outlines. Use `get_icon` for their bounds and tones, or
`get_icon {"dots":true}` for exact corners.

| Name | Subject | Paper / ink | Technique to borrow |
| --- | --- | --- | --- |
| orbit | Ringed planet | #242061 / #c3bbff | Clear a narrow channel before drawing the near arc |
| cherry | Pair of cherries | #ffbccb / #ae0c38 | Layer smaller light patches inside each fruit |
| boo | Ghost | #1e281c / #dbfc65 | Carve out two eyes and a mouth with paper tone |
| tempo | Joined notes | #c5a5ff / #4116aa | Carry the shape with bold stems and a sloping beam |
| sundown | Sun above water | #ff692a / #fff3bf | Separate curved bands with open rows |
| papillon | Butterfly | #a4ccff / #104bd2 | Frame midtone wings with dense veins and pale spots |

## Draw a new subject

1. Pick two contrasting colors. Set the ink with `set_colors` (mark) and the paper with `set_tile` (same
   from and to, glow null, rim false, corner_dots true). This style uses corner_dots for its own background
   cells. Turn it off for plain paper. Start near scale 0.9–0.95 when the outlines have their own margins.
2. Draw the main silhouette with `set_shape`. Use ellipses, polygons, corners or curved steps. Keep important
   strokes and openings at least two cells wide at 32 px (about 3.4 box units at the default scale).
3. Paint from back to front. Give each add shape a `tone` from 0 to 1. Start with 0.9–1 for the silhouette,
   0.45–0.7 for broad modeling and 0 for paper. Later shapes replace earlier tones locally. For a highlight
   or an opening that can be painted over, use an add shape at tone 0. A cut punches through every layer.
   Change an existing layer with `color_shape {"id":"glint","tone":0.2}`. Use one ink unless the user requests multiple colors or supplies a multicolor reference.
4. Tune the texture with `set_mosaic {"cells":48,"glyphs":"mixed"}`. Try 28–36 for a chunky mark or 56–72
   for fine shading. Use glyphs for an ASCII-like alphabet at a fixed size, or squares, dots or strokes for a single shape. The renderer samples the outlines on export.
   Skip set_grid, fill, fit_dots, individual dot edits and make_small for outline-based Mosaic marks.
5. Check `preview {"kinds":["detail","tile","menubar"]}`. At 512 px look for a continuous grid and smooth
   transitions. At 32 and 16 px check that gaps still separate the parts. Widen a cramped opening or simplify
   the silhouette before increasing grid density. Small sizes automatically use fewer cells and simpler glyphs.
   Mark-only and single-color drawings omit the paper dots.

## Example from scratch

For a crescent, draw a full disc with `set_shape {"id":"moon","ellipse":{"cx":14,"cy":16,"rx":11,"ry":11},"tone":1}`.
Add `set_shape {"id":"bite","ellipse":{"cx":19,"cy":13,"rx":9,"ry":9},"tone":0}`.
Place a smaller four-point spark inside the opening at tone 0.75. Its cells remain visible because the bite
is a local paper layer. Preview the spacing between the spark and the tips.
