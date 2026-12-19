---
name: mosaic-icons
description: Design Mosaic app icons using glass beads or flat tiles. Covers original marks, editable examples, ink coverage and small-size checks.
---

# Mosaic

One grid covers the tile. Choose `set_mosaic {"surface":"glass"}` for reflective round beads with a modest change
in size between paper and subject. Choose `set_mosaic {"surface":"tiles"}` for crisp flat tesserae with a dense,
mostly square subject and tiny paper dots. Both surfaces use the same outlines, glyph controls and gradient.
Squint at the preview to check the silhouette.

## Start

Keep the user's selected style. For a new Mosaic icon choose `set_style {"style":"mosaic"}` if needed.
Read `get_icon` before editing existing work. The default box is 32 units, the grid is 48 cells across the tile
and the finish setting is flat. Choose the surface with `set_mosaic`. Grid density is independent of the outline coordinates.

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
| neon-disco | Disco ball | Midnight purple / coral through teal | Keep one round outline and give its beads an editable gradient |

## Draw a new subject

1. Pick contrasting ink and paper colors. Set the ink and reflected highlight with `set_colors` (mark and
   accent). Set the paper and silhouette with `set_tile`. Use matching from and to for a uniform paper
   color, or pick two related shades for a gradient. The corner_dots setting extends the chosen grid across
   the paper. Start near scale 0.9–0.95 when the outlines have their own margins.
2. Draw the main silhouette with `set_shape`. Use ellipses, polygons, corners or curved steps. Keep important
   strokes and openings at least two cells wide at 32 px (about 3.4 box units at the default scale).
3. Paint from back to front. Give each add shape a `tone` from 0 to 1. Start with 0.9–1 for the silhouette,
   0.45–0.7 for broad modeling and 0 for paper. Later shapes replace earlier tones locally. For a highlight
   or an opening that can be painted over, use an add shape at tone 0. A cut punches through every layer.
   Change an existing layer with `color_shape {"id":"glint","tone":0.2}`. One ink can carry a full gradient.
   For a multicolor wash, use `set_mosaic` with a gradient. Its colors are evenly spaced between two points in mark
   coordinates. Set an outline's color explicitly for details that should keep their own ink. Pass `gradient: null`
   to return to the mark ink.
4. Tune the texture with `set_mosaic {"cells":48,"glyphs":"mixed"}`. Try 28–36 for a chunky mark or 56–72
   for fine shading. On glass, mixed uses round beads with reflections that follow the broad light. Dots uses
   round beads with even reflections. On flat tiles, mixed uses squares in dense areas and simpler marks at
   the edges. Squares, glyphs and strokes give the mark alternate shapes. The renderer samples the outlines on export.
   Skip set_grid, fill, fit_dots, individual dot edits and make_small for outline-based Mosaic marks.
5. Check `preview {"kinds":["detail","tile","menubar"]}`. At 512 px look for a continuous grid and smooth
   transitions. At 32 and 16 px check that gaps still separate the parts. Widen a cramped opening or simplify
   the silhouette before increasing grid density. Small sizes use fewer cells and simplify the reflections.
   Mark-only and single-color drawings omit the paper texture.

## Neon Disco

On an empty Mosaic canvas, call `start_example {"name":"neon-disco"}`. It loads a single editable circle,
a midnight-purple field and a gradient from coral to teal. Use `set_mosaic {"surface":"tiles"}` for the
flat-tile version and `set_mosaic {"surface":"glass"}` to switch back to beads. Call `get_icon` to read
the current surface and gradient. Use `set_mosaic` to change the colors or direction and `set_shape`
with id `ball` to resize the outline.

To build the same theme from scratch on a blank 32-unit canvas, call these tools in order.

```text
set_style {"style":"mosaic"}
set_tile {"shape":"squircle","from":"#342549","to":"#100b20","glow":"#2b1641","rim":true,"corner_dots":true,"scale":0.95}
set_colors {"mark":"#ae62ed","accent":"#e1aff5","menubar":"#d587ec"}
set_shape {"id":"ball","ellipse":{"cx":16,"cy":16,"rx":11,"ry":11},"tone":1}
set_mosaic {"cells":56,"glyphs":"mixed","gradient":{"from":{"x":10,"y":7},"to":{"x":22,"y":25},"colors":["#ff8968","#ff598f","#ee58d4","#a562ff","#656cfa","#40c6fb","#54efd6"]}}
rename {"name":"Neon Disco"}
```

Equal ellipse radii make the silhouette round. Keep the colors inside that one outline and let partial bead
coverage soften its edge. At 512 px, 56 cells make the edge finer without crowding the individual beads.
At 16 and 32 px the renderer adapts density to the available pixels, so check the outline and contrast there
before changing the grid. The tile shape controls the outer app icon independently of the ball.

## Example from scratch

For a crescent, draw a full disc with `set_shape {"id":"moon","ellipse":{"cx":14,"cy":16,"rx":11,"ry":11},"tone":1}`.
Add `set_shape {"id":"bite","ellipse":{"cx":19,"cy":13,"rx":9,"ry":9},"tone":0}`.
Place a smaller four-point spark inside the opening at tone 0.75. Its cells remain visible because the bite
is a local paper layer. Preview the spacing between the spark and the tips.
