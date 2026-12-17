/** Editable reference design. Shapes and dots share the same silhouette and drawing order. */
import { blankIcon, type Icon, type Point, type Shape } from "./model";
import { fitGrid } from "./taper";

// Ellipse in the tilted plane of the rings, rotated by atan(1/2).
const arc = (a: number, b: number, start: number, end: number, n: number) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = start + ((end - start) * i) / n,
      x = a * Math.cos(t),
      y = b * Math.sin(t);
    return { x: +(16 + x * 0.8944 + y * 0.4472).toFixed(3), y: +(16 - x * 0.4472 + y * 0.8944).toFixed(3) };
  });
const pi = Math.PI;
const shape = (id: string, corners: Point[], color?: string, edge?: string): Shape => ({ id, op: "add", corners, color, edge });
const star = (x: number, y: number, r: number) =>
  shape(
    "star" + x,
    Array.from({ length: 8 }, (_, i) => ({
      x: x + Math.cos((i * pi) / 4) * r * (i % 2 ? 0.32 : 1),
      y: y + Math.sin((i * pi) / 4) * r * (i % 2 ? 0.32 : 1),
    })),
    "#ffcb71",
    "#fff3bf",
  );
export function orbitExample(style: string, ringPadding = 0): Icon {
  const radius = 0.19,
    rim = 0.29;
  const icon = blankIcon("Orbit");
  icon.style = style;
  Object.assign(icon.tile, { from: "#17194e", to: "#090a21", glow: "#4e39be", scale: 0.84, cornerDots: true });
  icon.colors.mark = "#7743f8";
  icon.colors.accent = "#fff4d8";
  icon.emblem = {
    radius,
    rim,
    edge: "#beacff",
    ...(style === "emblem" && { texture: 0.76 }),
    textureDot: 0.73,
    textureAlpha: [1, 0.87, 0.12, 0.02, 0.72, 0.06],
    textureAngle: -62,
    textureShrink: 0.47,
    textureLight: 0.46,
    shadow: 0.45,
  };
  icon.grid = { x: 16, y: 16, pitch: 1.12, slant: 0 };
  icon.dot = 0.85;
  const hit = (a: number, b: number, r = 9.2) => Math.acos(Math.sqrt((r ** 2 - b * b) / (a * a - b * b)));
  const outer = hit(16, 5.6),
    inner = hit(13.6, 3.38);
  const a = Math.asin((5.6 * Math.sin(outer)) / 9.2),
    b = Math.asin((3.38 * Math.sin(inner)) / 9.2);
  const bottom = [...arc(9.2, 9.2, a, pi - a, 32), ...arc(16, 5.6, pi - outer, outer, 24).slice(1, -1)];
  const top = [...arc(9.2, 9.2, pi - b, 2 * pi + b, 54), ...arc(13.6, 3.38, inner, pi - inner, 24).slice(1, -1)];
  // Account for the rounded edge on both the ring and the globe at the rear intersections.
  const reach = 9.2 + 2 * (radius + rim) - 0.09;
  const o = hit(16, 5.6, reach),
    h = hit(13.6, 3.38, reach);
  const ao = Math.asin((5.6 * Math.sin(o)) / reach),
    ah = Math.asin((3.38 * Math.sin(h)) / reach);
  const ring = [
    ...arc(16, 5.6, -o, pi + o, 90),
    ...arc(reach, reach, pi + ao, pi + ah, 6).slice(1, -1),
    ...arc(13.6, 3.38, pi + h, -h, 90),
    ...arc(reach, reach, -ah, -ao, 6).slice(1, -1),
  ];
  icon.shapes = [
    shape("south", bottom, "#5628d5", "#ae88ff"),
    shape("north", top),
    { ...shape("ring", ring, "#ff912a", "#ffda7c"), mono: "gap" },
    star(6.6, 6.4, 1.58),
    star(25.8, 25, 1.05),
  ];
  // Space ring dots by arc length. Hide the far side inside the planet.
  for (const [a, b] of [
    [15.48, 5.08],
    [14.24, 3.98],
  ] as const) {
    const pts = arc(a, b, 0, 2 * pi, 500);
    let dist = 0;
    const lengths = pts.map((p, i) => (i ? (dist += Math.hypot(p.x - pts[i - 1]!.x, p.y - pts[i - 1]!.y)) : 0));
    const n = Math.round(dist / 1.065);
    for (let i = 0; i < n; i++) {
      const p = pts[lengths.findIndex((l) => l >= (dist * i) / n)]!;
      if (i > n / 2 && Math.hypot(p.x - 16, p.y - 16) < 9.85) continue;
      icon.dots.push({ ...p, r: 0.455, color: i > n / 2 ? "#ff852a" : "#ffc04a" });
    }
  }

  // Reserve the ring first. Taper the planet against it and color by latitude.
  const reserved = icon.dots.map((dot) => ({ ...dot, r: dot.r + ringPadding }));
  for (const dot of fitGrid({ ...icon, dots: reserved }, (p) => 9.52 - Math.hypot(p.x - 16, p.y - 16), 0.16, -Math.atan(0.5))) {
    const { x, y } = dot;
    const u = (x - 16) * 0.8944 - (y - 16) * 0.4472,
      v = (x - 16) * 0.4472 + (y - 16) * 0.8944;
    const t = v + 0.027 * u * u;
    const color = t < -4 ? "#b089ff" : t < -2 ? "#9665ff" : t < 1 ? "#7952ff" : t < 3 ? "#ae70ff" : "#6750ff";
    icon.dots.push({ ...dot, color });
  }
  for (const [x, y, r] of [
    [6.6, 6.4, 0.51],
    [25.8, 25, 0.4],
  ] as const) {
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      icon.dots.push({ x: x + dx * r * 2, y: y + dy * r * 2, r: dx || dy ? r * 0.65 : r, color: "#ffca69" });
  }
  return icon;
}
