/** Editable Mosaic studies. Design in percentages, then put the outlines in the normal 32-unit box. */
import { blankIcon, type Point, type Shape } from "./model";
import { ellipse, outlineFromSteps, round } from "./geometry";

const palettes = {
  orbit: ["Orbit", "#242061", "#c3bbff"],
  cherry: ["Cherry", "#ffbccb", "#ae0c38"],
  boo: ["Boo", "#1e281c", "#dbfc65"],
  tempo: ["Tempo", "#c5a5ff", "#4116aa"],
  sundown: ["Sundown", "#ff692a", "#fff3bf"],
  papillon: ["Papillon", "#a4ccff", "#104bd2"],
} as const;
export type SharedExampleName = keyof typeof palettes;
export const SHARED_EXAMPLE_NAMES = Object.keys(palettes) as SharedExampleName[];
export const MOSAIC_NAMES = [...SHARED_EXAMPLE_NAMES, "neon-disco"] as const;
export type MosaicName = (typeof MOSAIC_NAMES)[number];

const { PI, sin, cos } = Math;
type Pair = [number, number];
const point = ([x, y]: Pair) => ({ x, y });
const curve = (from: Pair, ...steps: (Pair | [number, number, number, number])[]) =>
  outlineFromSteps(
    point(from),
    steps.map((s) => (s.length === 2 ? point(s) : { curve: { x: s[0], y: s[1] }, to: { x: s[2], y: s[3] } })),
  );
const arc = (rx: number, ry: number, start: number, end: number) =>
  Array.from({ length: 49 }, (_, i) => {
    const t = start + ((end - start) * i) / 48;
    return { x: rx * cos(t), y: ry * sin(t) };
  });
const place = (points: Point[], x: number, y: number, angle: number) =>
  points.map((p) => ({ x: x + p.x * cos(angle) - p.y * sin(angle), y: y + p.x * sin(angle) + p.y * cos(angle) }));
const oval = (x: number, y: number, a: number, b: number, t = 0) => place(ellipse(0, 0, a, b), x, y, t);
// A narrow strip along a curve, for the stems, veins and waves.
function stroke(points: Point[], width: number) {
  const edge = (side: number) =>
    points.map((p, i) => {
      const a = points[i - 1] ?? p,
        b = points[i + 1] ?? p;
      const k = (side * width) / (2 * Math.hypot(b.x - a.x, b.y - a.y));
      return { x: p.x + (b.y - a.y) * k, y: p.y - (b.x - a.x) * k };
    });
  return [...edge(1), ...edge(-1).reverse()];
}

export function mosaicExample(name: MosaicName) {
  if (name === "neon-disco") {
    const icon = blankIcon("Neon Disco", "mosaic");
    icon.tile = { ...icon.tile, from: "#342549", to: "#100b20", glow: "#2b1641", rim: true };
    icon.colors = { mark: "#ae62ed", accent: "#e1aff5", menubar: "#d587ec" };
    icon.shapes = [{ id: "ball", op: "add", tone: 1, corners: ellipse(16, 16, 11, 11) }];
    icon.mosaic = {
      cells: 56,
      glyphs: "mixed",
      gradient: {
        from: { x: 10, y: 7 },
        to: { x: 22, y: 25 },
        colors: ["#ff8968", "#ff598f", "#ee58d4", "#a562ff", "#656cfa", "#40c6fb", "#54efd6"],
      },
    };
    return icon;
  }
  const [title, paper, ink] = palettes[name];
  const icon = blankIcon(title, "mosaic");
  icon.tile.from = icon.tile.to = paper;
  icon.colors.mark = ink;
  const unit = (v: number) => round(icon.box * (0.5 + (v - 50) / (100 * icon.tile.scale)));
  const add = (id: string, points: Point[], tone = 1) => {
    const shape: Shape = { id, op: "add", tone, corners: points.map((p) => ({ x: unit(p.x), y: unit(p.y) })) };
    icon.shapes.push(shape);
  };
  switch (name) {
    case "boo":
      add(
        "body",
        curve(
          [19, 80],
          [19, 47],
          [19, 15, 50, 15],
          [81, 15, 81, 47],
          [81, 80],
          [81, 85, 76, 82],
          [66, 74],
          [54, 83],
          [50, 86, 46, 83],
          [34, 74],
          [24, 82],
          [19, 85, 19, 80],
        ),
      );
      add("shade", curve([19, 80], [19, 47], [19, 27, 37, 19], [29, 32, 30, 49], [30, 77], [24, 82], [19, 85, 19, 80]), 0.62);
      for (const x of [46, 67]) add("eye-" + x, oval(x, 45, 5.5, 8), 0);
      add("smile", stroke(curve([52, 58], [56, 61, 61, 58]), 2.8), 0);
      break;
    case "tempo":
      add("beam", curve([32, 27], [78, 16], [81, 15, 81, 19], [81, 64], [72, 64], [72, 38], [41, 45], [41, 73], [32, 73]));
      add("shine", curve([35, 30], [78, 20], [78, 24], [35, 35]), 0.58);
      for (const [x, y] of [
        [27, 72],
        [67, 63],
      ] as const) {
        add("note-" + x, oval(x, y, 14.4, 11, -0.34));
        add("glint-" + x, oval(x - 3, y - 2, 7, 3, -0.48), 0.63);
      }
      add("spark", curve([15, 31], [18, 44, 26, 45], [17, 46, 15, 57], [13, 46, 5, 45], [13, 44, 15, 31]), 0.8);
      break;
    case "cherry":
      add("left-stem", stroke(curve([28, 66], [51, 47, 53, 20]), 3.8));
      add("right-stem", stroke(curve([53, 20], [55, 39, 74, 59]), 3.8));
      add("right-leaf", curve([53, 21], [68, 8, 86, 26], [67, 40, 53, 21]));
      add("right-vein", stroke(curve([54, 21], [77, 25]), 1.3), 0.25);
      add("left-leaf", curve([54, 19], [32, 11, 22, 38], [46, 39, 54, 19]), 0.77);
      add("left-vein", stroke(curve([52, 20], [28, 35]), 1.4), 0.03);
      for (const [x, y, t] of [
        [30, 66, 0.28],
        [70, 61, -0.3],
      ] as const) {
        const fruit = (id: string, pts: Point[], tone = 1) => add(id + "-" + x, place(pts, x, y, t), tone);
        fruit("fruit", curve([0, -15], [-19, -22, -19, -3], [-19, 10, -9, 16], [0, 20, 9, 16], [19, 10, 19, -3], [19, -22, 0, -15]));
        fruit("light", oval(-5, -3, 12, 13), 0.78);
        fruit("shine", oval(-8, -6, 6, 9, 0.65), 0.59);
        fruit("glint", oval(-9, -7, 2.7, 5, 0.65), 0);
        fruit("fleck", oval(-12, 1, 1.5, 1.5), 0.1);
        fruit("dimple", stroke(curve([-4, -14], [0, -11, 4, -14]), 1.5), 0.16);
      }
      break;
    case "sundown": {
      const cap = (y: number) => {
        const a = Math.asin((y - 46) / 31);
        return place(arc(31, 31, PI - a, 2 * PI + a), 50, 46, 0);
      };
      add("sun", cap(49), 0.59);
      add("middle", cap(41), 0.76);
      add("crown", cap(31), 0.97);
      for (let i = 0; i < 4; i++) {
        const wave = Array.from({ length: 49 }, (_, j) => {
          const x = 50 + (j / 24 - 1) * (41 - 5 * i);
          return { x, y: 56 + i * 8 + 2.4 * sin(x * 0.145 + i * 0.45) };
        });
        add("wave-" + i, stroke(wave, 4.6), 1 - i * 0.1);
      }
      break;
    }
    case "orbit": {
      const tilt = (pts: Point[]) => place(pts, 50, 50, -0.487);
      const ring = (outer: number, inner: number, a: number, b: number) => tilt([...arc(46, outer, a, b), ...arc(39, inner, b, a)]);
      add("far-ring", ring(15, 8.2, PI, 2 * PI), 0.74);
      add("clearance", oval(50, 50, 29.5, 29.5), 0);
      add("planet", oval(50, 50, 27, 27), 0.72);
      add("light", tilt(oval(-5, -4, 21.5, 22)), 0.96);
      add("stripe", tilt(curve([-25, -10], [-3, -4, 25, -12], [26, -7], [0, 0, -26, -5])), 0.54);
      add("ring-gap", ring(18, 5.6, 0, PI), 0);
      add("near-ring", ring(15, 8.2, 0, PI));
      for (const [x, y, s] of [
        [22, 24, 9],
        [77, 78, 7],
      ] as const)
        add("star-" + x, place(curve([0, -s], [0, 0, s, 0], [0, 0, 0, s], [0, 0, -s, 0], [0, 0, 0, -s]), x, y, 0));
      break;
    }
    case "papillon":
      for (const side of [-1, 1]) {
        const wing = (id: string, pts: Point[], tone = 1) =>
          add(
            (side < 0 ? "left-" : "right-") + id,
            pts.map((p) => ({ x: 50 + side * p.x, y: p.y })),
            tone,
          );
        wing(
          "wing",
          curve(
            [1, 52],
            [9, 34, 29, 22],
            [48, 7, 42, 32],
            [40, 46, 26, 51],
            [45, 55, 23, 79],
            [18, 81, 15, 77],
            [10, 83, 7, 76],
            [1, 73, 1, 52],
          ),
        );
        wing("upper", curve([3, 51], [17, 28, 37, 22], [36, 45, 21, 49], [5, 53]), 0.43);
        wing("lower", curve([4, 55], [19, 47, 30, 55], [32, 66, 20, 73], [6, 74, 4, 55]), 0.53);
        const veins = [
          curve([3, 52], [16, 44, 38, 22]),
          curve([4, 53], [22, 48, 39, 33]),
          curve([4, 54], [35, 45]),
          curve([4, 54], [15, 53, 31, 64]),
          curve([4, 55], [22, 76]),
          curve([4, 55], [12, 76]),
          curve([4, 55], [32, 56]),
          curve([12, 43], [22, 43, 23, 51]),
          curve([13, 53], [21, 58, 16, 65]),
        ];
        veins.forEach((v, i) => wing("vein-" + i, stroke(v, 1.3), 0.97));
        for (const [x, y] of [
          [37, 20],
          [40, 26],
          [39, 32],
          [36, 38],
          [32, 44],
          [31, 60],
          [28, 67],
          [22, 74],
          [16, 75],
          [10, 72],
        ] as const)
          wing("spot-" + y, oval(x, y, 1.35, 1.7), 0.02);
        wing("eye", oval(24, 60, 4.2, 4.6), 0.95);
        wing("pupil", oval(24, 60, 2, 2.4), 0.1);
        wing("antenna", stroke(curve([1, 43], [2, 34, 10, 28]), 1.25));
        wing("tip", oval(10, 28, 1.2, 1.2));
      }
      add("body", oval(50, 54, 2.3, 16));
      add("head", oval(50, 41, 2.4, 3));
  }
  return icon;
}
