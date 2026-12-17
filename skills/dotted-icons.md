---
name: dotted-icons
description: Design rules for the "dotted" style — marks made only of round dots on a grid. Read before designing any dotted mark.
---

# Dotted icons

A dotted mark is built only from round dots on a grid. These rules come from making a dotted lightning bolt that had
to read in a macOS menu bar at 16 pt; each one fixed a real failure.

On a blank canvas, use `start_example` with the matching name for orbit (planet), cherry, boo (ghost),
tempo (music), sundown (sun and waves) or papillon (butterfly). The six examples use one mark color.
Preserve fitted dots with `fill: false` on outline edits.

## 1. Outlines first, never hand-placed dots
Define every shape as a **straight-edged polygon** (`set_shape`) and let the fill place the dots. Hand-placed dots give
wobbly diagonals.

Measure the edge angles once and derive every corner from them. Use `steps` with angles instead of guessing corners:
`{angle, toY}` runs an edge at a known angle to a row, `{angle, meetAngle}` finds the corner where two known edges meet.
Reuse the same few angles across the mark: parallel edges make it calm.

Angles: 0 points right, 90 up, 180 left, 270 down. An edge falling down-left at 48° is `angle: 228`.

## 2. Fill row by row, edge to edge
The fill finds where each grid row crosses the outline and runs dots from the left edge to the right edge:
of the two counts that fit (floor and ceil of `(width + gap) / pitch`) it takes the one whose spacing stays closest to
the pitch, with `size = min(dot, (width + gap) / count − gap)`, spread evenly so the first and last dot touch the edges.
A fixed-pitch fill would leave the right edges ragged; rounding the count alone would open holes in narrow rows.

- A tight row shrinks **all** its dots together, never one.
- Dots below about 36% of full size are dropped.
- Shrunk dots should be deliberate. Check `get_icon` for the ones the fill made.

### Curves and overlapping colors
For curved silhouettes or overlapping colors, define outlines back to front with `set_shape`, then call
`fit_dots {}` once. It rebuilds the full mark from the front layer back, reserving room around foreground dots
and cuts. Ordinary `fill` remains best for straight rows. Both replace custom dots, so use them before hand edits.
Check both sides of each color boundary with `preview {kinds: ["detail"]}`. Where a diagonal or curve leaves a
wedge at the end of a row, fit a smaller dot in the same color as that row. Start at the next grid position and
shrink the radius to leave clearance from the neighboring dots. If needed, nudge it toward the row by up to a
third of the pitch. Skip dots below 36% of full size. Leave the regular spaces between rows and intentional holes
open. Make these edits after the final fill.

For a multicolor ringed planet on a blank canvas, `start_example {name: "orbit", multicolor: true}` gives the editable reference.
The ring dots follow equal distances along the curve. The planet tapers against them. Keep these dots when
editing the example. Use `paint_dots` for colors and `edit_dots` for local adjustments. A refill loses the arcs.

### Points: blunt or tapered
A point (a star's arms, a bolt's tip, a leaf's end) ends one of two ways. Pick one per mark and use it on every point.
- **Blunt**, for bold, chunky marks: make the tip at least one dot wide (e.g. 1.75 units for a 2 dot) so it ends on a
  whole dot.
- **Tapered**, for sharp, fine points: mix dot sizes. Keep full dots in the body and step them down toward the tip,
  about 100% → 75% → 45% → 35% of the full dot along the last 3–4 rows or dots. A star's top arm that read well:
  rows of 1, 2, 3 dots at 35%, 44%, 73%, then full rows. Short side arms end on one or two dots at about 65%; wide
  bottom arms go about 75% → 65%. Same size within a row (or along an arm's cross-section), smaller toward the tip.

How to taper:
1. Draw the outline and `fill` first. Narrow rows already shrink a little; they don't taper on their own.
2. Then size the tip dots with `edit_dots`: select each tip step (a `rect` or `near` around those dots, or `indices`
   from `get_icon`) and set `r` (radius = size × dot / 2), or `scale` them. Go tip-first, one step per call.
3. A dot the fill dropped (under 36%) can be put back at the tip with `add_dots { x, y, r }`.
4. **Taper last.** `fill`, `set_shape` with refill and `set_grid` refill the dots and reset their sizes. Finish the
   outline, the grid and the colors, then taper; if you refill afterwards, taper again.
5. Look at `preview`: each step should read as smaller than the one before, never as a stray speck. 35% is about the
   smallest that still shows at app-icon size; at 16 px only the small mark matters (rule 5), so keep its tips blunt.

Finer points need more rows: a detailed mark (a star with five sharp arms) reads better on a finer grid, e.g. pitch
1.65, dot 1.1 (about 18 rows), than on pitch 3.

## 3. Slant the grid to match the main diagonal
`set_grid` with `slant_angle` set to the mark's main diagonal edge: slant = −pitch × that edge's run per unit down. Rows
then shift with the edge and dots line up along it. Lines (`add_line`) and snapping follow the slant.

## 4. Design on the real pixel grid
The default box is **32 units = the physical pixels of 16 pt at 2x**. Pitch 3, dot 2 gives about 10 rows.
**Dot ≈ ⅔ of the pitch.** Leave a clear gap (a third of the pitch) between dots: bigger dots touch and read as beads,
which looks heavy at app-icon size. Go above 0.75 × pitch only when the person asks for chunky dots. Below dot 2 the
menu bar at 2x starts to blur.
Keep dot centers and sizes in mind as real pixels: `get_icon` reports the smallest dot and gap in px at 32 and 16.

## 5. Small sizes need their own simplified mark
At 16 pt @1x (16 px) the full grid blurs. Build a **small mark** with `make_small`: the same outline and angles in a
smaller box (the bolt used 26 instead of 32) filled with the same pitch, so it has fewer, larger dots; give it `dot: 2.5` so they stay solid at 16 px. Never just
scale the full grid down. Check the smallest dot in real pixels: the bolt went from 1.1 px to 2.1 px at 16 pt. The small
mark is used automatically below `smallBelow` px (default 24).

## 6. A mark made of dots is only dots
No outline around it, no fill between the dots. Scale the whole mark together; don't resize single dots to "fix" a
silhouette — change the outline instead.

### Color
Use one mark color by default. Keep the dots on different parts of the mark in the same hue.
For a multicolor request or reference, a shape can have its own color (`color_shape`, or `color` on `set_shape`): every fill colors the dots inside it, the
last shape winning where shapes overlap. Dots can also each have their own color: `paint_dots` colors a disc or ring (`ring`), a shape, a region or chosen
indices, and `null` returns them to the mark color. Use color to separate parts of the mark (a teal center in a pink
ring), not to draw detail the dots can't hold. Keep it to two or three colors, and check them at 32 px: neighbouring
colors of similar brightness blur into one. Menu bar templates are always one color, so the shape must read without
the colors. For a 3D look (isometric blocks, coins), `add_solid` adds a top and its visible sides as shapes
with a light top and shaded sides, and the fill colors their dots to match.

## 7. Menu bar icons
A menu bar icon is a **template** (black, takes the bar's foreground color) plus a **colored** variant (e.g. gold
`#F5B400`). It must read on light and dark bars: always look at `preview` with `kinds: ["menubar"]` and check both.
One-color drawings ignore dot colors. Where a colored part carries the mark (eyes, a lens), `color_shape mono: "hole"`
leaves its dots out there (a later shape on top fills again); `mono: "hide"` drops decoration from the glyph;
`mono: "gap"` on a piece in front clears the dots behind it along its outline, so overlapping pieces stay apart.

## 8. App icon
Put the mark on a tile (`set_tile`): a dark rounded tile with a subtle rim, a faint dot field in two opposite corners
that fades toward the center, and a glass finish on the mark (`set_finish glass`). At small sizes the outline must stay
clear and the texture recedes (the renderer fades the corner dots below ~128 px). See the `app-tile` skill.

## 9. One geometry
Everything (previews, every export) renders from this one icon document. Don't make a second copy of the shape for some
size: change the geometry, or the small mark.

## Checklist before you call it done
- Silhouette recognizable at 16 px in the menu bar preview, light and dark.
- Diagonals straight (outline-driven), right edges not ragged.
- Few accidental shrunk dots; points all blunt or all tapered (tapered steps get smaller toward the tip); smallest
  dot ≥ ~2 px at 16 pt @2x and on the small mark at 1x.
- Mark centered (`get_icon` "off center by" near 0, or `center`).

## Worked example: the dotted bolt
Box 32, pitch 3, dot 2, rows from y 2.5. Edge angles: top-left 57°, top-right and bottom-right 48°, tail's left edge 77°.

```
set_grid { box: 32, pitch: 3, dot: 2, y: 2.5, slant_angle: 57.1 }
set_shape {
  id: "bolt",
  start: { x: 15.05, y: 1.25 },
  steps: [
    { angle: 0, toX: 27.8 },          // flat top
    { angle: 228.1, toY: 12.6 },      // top-right edge, 48° falling left, to the notch
    { angle: 0, toX: 28.4 },          // notch shelf
    { angle: 228.1, toY: 30.75 },     // bottom-right edge, 48°
    { angle: 180, toX: 10.22 },       // tip, 1.75 wide: ends on a full dot
    { angle: 77.2, toY: 18.95 },      // tail's left edge, 77°
    { angle: 180, meetAngle: 57.1 }   // shoulder, then back up the 57° edge to the start
  ]
}
make_small { box: 26, dot: 2.5 }
```
That fills 40 dots in rows of 5 4 4 4 7 7 3 3 2 1; the small mark has 27 dots with the same outline.
