---
name: emblem-icons
description: Design rules for the emblem styles ("solid-emblem" and "emblem", the dotted emblem) — a solid shape with round corners, a lit rim, a drop shadow, and in the dotted one a fine dot texture inside. Read before designing any emblem mark.
---

# Emblem icons

An emblem mark is the outline itself, drawn as one solid body. Two styles share these rules and every `set_emblem`
setting; they only start from different settings:
- **Emblem** (`solid-emblem`): the badge alone, no texture. Bold and calm: app tiles, brand marks, simple shapes.
- **Emblem & Dots** (`emblem`): the same badge with a fine dot texture inside that catches the light. Richer and more
  crafted; it bridges to the dotted style. Use it when the person wants dots but a solid, readable silhouette.

Dots in the dotted emblem are a texture on the body, not the shape: the texture comes from the outlines when the icon
is drawn. The mark's own dots (from `fill`, `add_dots`, …) are not drawn in either style, so don't use the dot tools
here. `set_emblem` stores only what you change; the rest follows the style, so switching between the two emblem styles
adds or removes the texture unless you set `texture` yourself.

The look, from outside in: a soft drop shadow; a rim lit by the way each edge faces (cream on edges facing up and
left, the `edge` color across, deeper copper on edges facing down and right, turning smoothly round the corners); the
body, a diagonal gradient of the mark color, sunk below the rim (shaded under the lit edges, catching light along the
far ones); and the dot texture on top, pale gold, one size, its alpha in soft bands.

Light always comes from the top left, so give the mark edges that face several ways: a shape with only flat and upright
edges gets flatter lighting.

On a blank canvas, use `start_example` with the matching name for orbit (planet), cherry, boo (ghost),
tempo (music), sundown (sun and waves) or papillon (butterfly). The six examples use one mark color.
Preserve fitted dots with `fill: false` on outline edits.

## 1. Outlines are the mark
Draw every part with `set_shape`, measuring edge angles and deriving corners from them, as in the dotted style. Shapes
with `op: "add"` merge into one body; `op: "cut"` punches holes (the rim runs around the hole too).

The outline you give is the **core**: the drawn mark grows by `radius + rim` on every side, with round corners. So keep
the core that much inside where you want the outer edge, about 1.2 units on a 32 box with the defaults. Sharp tips
get rounded and come out shorter; extend them a little.

Emblems can curve: a step `{curve: {x, y}, to: {x, y}}` bends toward the curve point on its way to `to`. Use curves
for what is round in the real thing (a rocket's nose, swept fins, a flame, a leaf, a drop) and keep straight edges
where the object is straight; a mark of only curves goes soft and loses its stance. Curves suit both emblem styles; the
dots style can take them too, but its rows read best along straight edges.

### Overlapping outlines
Decide which edge continues through each crossing. Draw the back piece first and the uninterrupted front
piece last. Replacing an existing shape by id preserves its position in the drawing order. For a loop that
passes behind an object and comes out in front, trim away the hidden rear arc. Leave the near arc continuous.
Allow for the growth of **both** rims when placing the rear endpoints. Avoid global cuts for local occlusion.
Inspect both junctions with `preview {kinds: ["detail"]}` and check for corners poking through the front edge.

For a multicolor ringed planet on an empty canvas use `start_example {name: "orbit", multicolor: true}`. The two planet segments precede
the ring. Its rear ends follow the expanded globe. Keep `fill: false` on shape edits to preserve custom dots.
For this example when changing styles use `set_emblem` with `texture: 0` for solid or `texture: 0.76` for textured.

## 2. Proportions that work (32-unit box)
- `radius` 0.4–0.6: soft corners that still read as straight-edged. Above 1 the mark turns blobby.
- `rim` 0.6–0.9: about 1/40 of the mark's height. Thicker reads as a cartoon outline.
- `texture` 0.55–0.7 with `texture_dot` 0.55–0.65: fine enough to read as a surface, not as dots. Coarser than 1
  starts to look like the dotted style; at that point use the dotted style.
- `shadow` 0.4–0.7.
- Tile `scale` 0.65–0.75: emblems want more air than dotted marks because of the rim and shadow.

## 3. Texture: dots that catch light
The texture should read as a surface catching light, not as a pattern. The staggered rows can catch light through alpha alone or taper across a curved surface. Start with the defaults for a metallic finish.

- `texture_alpha` [1, 0.25, 0.9, 0.15] along `texture_angle` −40: soft bands across the mark, perpendicular to a
  bolt's main slant. Point the angle across the mark's main diagonal edges (their angle − 90) so the bands run with
  them. Two stops ([1, 0.3]) give one calm fade; four give a livelier, metallic surface. Keep the brightest stop at the
  light (top left) and let the last one nearly vanish.
- `texture_light` 0.6–0.9: dots brightest just inside edges that face the light and fading inside the edges that face
  away. This is what makes each arm of a shape look lit on its own; at 0 the bands ignore the shape.
- `texture_shrink` 0 by default. Use it (0.3–0.6) only for a deliberate halftone look, and then lower the light.
- For a rounded surface like Orbit, try `texture_dot` 0.73, `texture_alpha` [1, 0.87, 0.12, 0.02, 0.72, 0.06],
  `texture_angle` −62, `texture_shrink` 0.47 and `texture_light` 0.46. Rotate the fade to suit the form.
- No texture (`texture: 0`) suits plain, bold emblems; it also helps busy outlines with many small parts.

## 4. Color
Three colors carry it, all warm or all cool together:
- `colors.mark`: the body, a mid-tone (copper `#A5602A`). The gradient lightens it toward the accent and darkens it
  toward the bottom right on its own: pick the middle tone.
- `emblem.edge`: the rim, lighter and more saturated than the body (gold `#E9B86A`).
- `colors.accent`: the light: the rim's top-left highlight, the texture, the tile's corner dots and tile rim (pale gold
  `#FFE7B0`).

Use one base color across the mark by default. Let the rim and lighting give it depth.
For a multicolor request or reference, shapes can have their own colors: `color_shape` (or `color` on `set_shape`) gives a shape its own body color, and its
rim follows (that color lightened toward the accent) unless you give it its own `edge`. Each color is drawn as its
own lit body, later shapes over earlier ones, under one shared drop shadow: a gold star over purple trails, a red
cap on a white bottle. Draw the shape that should sit on top last. Keep the colors in one light: the accent lights
them all, so pick body colors of similar depth and let one carry the mark.

A dark tile (`from`/`to` two dark tones of the same hue, `glow` slightly lighter) makes the rim glow. The tile's
`corner_dots` echo the texture: keep them on.

## 5. Finishes
`gradient` (default), `glass` (adds a sheen on the top of the body), `glow` (a halo in the edge color behind the mark),
`flat` (rim and body in solid color, no texture). Menu bar templates are one color: the silhouette, see 6.

## 6. Small sizes
The texture coarsens at intermediate sizes and disappears below 48 mark pixels or when the dots would blur. The
silhouette must carry the mark at 16 px: check the menu bar preview. No small mark is needed.

One-color drawings (menu bar and tray glyphs, Android monochrome, iOS tinted) fill every shape solid, so a part told
apart only by its color vanishes into the silhouette. When that part is what makes the mark recognizable (a speaker's
cones, a camera's lens, a face's eyes), mark it with `color_shape mono: "hole"`: it is knocked out, and a shape drawn
after it on top fills again, so a cone with a cap reads as a ring with a dot. `mono: "hide"` leaves out decoration that
only clutters the glyph. Overlapping pieces (stacked windows, cards, a badge on a corner) merge into one blob: mark
each piece in front with `mono: "gap"` and it cuts a thin outline into what is behind it, in one-color drawings only.
The colored icon never changes with `mono`: never add cut or duplicate shapes to fix a glyph. Keep the silhouette alone when it already reads. Check the menu bar preview at 16 px: a hole
needs about a pixel of body around it, and a ring about a pixel of width, or they close up.

## 7. Depth: solids, not hand-drawn faces
Faces drawn as separate shapes each get their own rim and rounded corners, so a box falls apart into flat tiles. For
anything with volume (isometric blocks, boards, steps, books, coins, cylinders) use `add_solid`: give the top (`iso`
for an isometric rectangle, `ellipse` for a cylinder, or `corners`) and a `height`, and it adds the top and the sides
that face the viewer as one solid. The solid is one body with one rim; the faces meet at sharp seams with a thin lit
fold, the top catches the light and the right sides fall into shade. In one-color drawings the seams become thin gaps,
so the glyph still reads as a solid.

- Keep one viewing angle for every solid in the icon (the default 30° is isometric); mixing angles breaks the space.
- Stacking is drawing order: add the solids at the back (higher up the screen) first, then the ones in front.
- A thick slab reads better than a thin one at small sizes: a height of at least 2.5 units in a 32-unit box.
- Pieces of one object (a mouse's two buttons and body, a chopped board) line up on one grid with the same height and
  even gaps of about 1.8 units: the rims take about a unit each, so narrower gaps close up.
- Round corners with `iso.radius` (one value, or `[back, right, front, left]`): the curved side stays one smooth
  surface. Round only the corners on the object's outside, not where pieces face each other across a gap.
- Example, a mouse in three pieces (width 12, length 16, buttons 6 long, gaps 1.8, height 3.4), back pieces first:
  `add_solid {id: "left", iso: {cx: 17.3, cy: 10.1, width: 5.1, depth: 6, radius: [3, 0, 0, 0]}, height: 3.4}`,
  `add_solid {id: "right", iso: {cx: 23.3, cy: 13.5, width: 5.1, depth: 6, radius: [0, 3, 0, 0]}, height: 3.4}`,
  `add_solid {id: "body", iso: {cx: 12.6, cy: 16.3, width: 12, depth: 8.2, radius: [0, 0, 4.8, 4.8]}, height: 3.4}`.
- Recolor a face with `color_shape` (`<id>.top`, `<id>.side1`…); remove a whole solid with `remove_shape <id>`.
