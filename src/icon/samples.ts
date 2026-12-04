/** One sample icon, the same bolt drawn in any style: the style picker shows it so the styles compare at a glance. */
import { fillShapes, outlineFromSteps, slantForAngle } from "./geometry";
import { blankIcon, type Icon } from "./model";

/** The dotted bolt recipe (skills/dotted-icons.md): edges at 0° and 228.1°, a 57.1° slant for the grid. */
const BOLT = outlineFromSteps({ x: 15.05, y: 1.25 }, [
  { angle: 0, toX: 27.8 },
  { angle: 228.1, toY: 12.6 },
  { angle: 0, toX: 28.4 },
  { angle: 228.1, toY: 30.75 },
  { angle: 180, toX: 10.22 },
  { angle: 77.2, toY: 18.95 },
  { angle: 180, meetAngle: 57.1 },
]);

const samples = new Map<string, Icon>();

/** The bolt in `style`. Every style gets the same outline; dot styles fill it, shape styles draw it. */
export function boltSample(style: string): Icon {
  let icon = samples.get(style);
  if (!icon) {
    const base = blankIcon("Bolt");
    const grid = { ...base.grid, slant: slantForAngle(base.grid.pitch, 57.1) };
    const shapes = [{ id: "bolt", op: "add" as const, corners: BOLT }];
    icon = { ...base, style, grid, shapes, dots: fillShapes({ grid, dot: base.dot }, shapes) };
    samples.set(style, icon);
  }
  return icon;
}
