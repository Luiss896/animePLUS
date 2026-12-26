import { seededRandom } from "@/renderer/lib/motion";

import { clamp01, easeInOut } from "./use-scene";
import type { WingColours } from "./bird-wings";

/**
 * The two birds of the old Chinese tale, with one wing each: they can only fly together.
 * Their necks close into a heart. `side` is -1 for the left bird and 1 for the right one;
 * one unit is about the size of half the heart.
 */

type Point = [number, number];

const bezier = (a: Point, b: Point, c: Point, d: Point, t: number): Point => {
  const s = 1 - t;
  const at = (i: 0 | 1) =>
    s ** 3 * a[i] + 3 * s * s * t * b[i] + 3 * s * t * t * c[i] + t ** 3 * d[i];
  return [at(0), at(1)];
};

/** Fills a shape as wide as `widthAt` around a line of points. */
function fillRibbon(
  context: CanvasRenderingContext2D,
  points: Point[],
  widthAt: (share: number) => number
) {
  const left: Point[] = [];
  const right: Point[] = [];
  points.forEach(([x, y], i) => {
    const [ax, ay] = points[Math.max(0, i - 1)];
    const [bx, by] = points[Math.min(points.length - 1, i + 1)];
    const size = Math.hypot(bx - ax, by - ay) || 1;
    const half = widthAt(i / (points.length - 1)) / 2;
    left.push([x - ((by - ay) / size) * half, y + ((bx - ax) / size) * half]);
    right.push([x + ((by - ay) / size) * half, y - ((bx - ax) / size) * half]);
  });
  context.beginPath();
  [...left, ...right.reverse()].forEach(([x, y]) => context.lineTo(x, y));
  context.closePath();
  context.fill();
}

const PLUMES = 9;

/** Long tail feathers, each with a round eye at the end, all blown the same way. */
export function drawTail(
  context: CanvasRenderingContext2D,
  side: -1 | 1,
  { light, base, dark }: WingColours,
  time: number,
  wind: number
) {
  for (let i = 0; i < PLUMES; i++) {
    const random = (n: number) => seededRandom(i * 5 + n + (side === 1 ? 70 : 0));
    const fan = (i / (PLUMES - 1)) * 2 - 1;
    const length = 4.6 + random(1) * 2.4;
    const points = Array.from({ length: 19 }, (_, step): Point => {
      const t = step / 18;
      const wave =
        Math.sin(time * 2.7 - t * 4.6 + i * 0.7 + side) * 0.5 +
        Math.sin(time * 4.6 - t * 7.5 + i) * 0.14;
      return [
        side * 0.42 + (fan * 0.95 + side * 0.35) * t + wind * t ** 1.6 * length * 0.62 + wave * t,
        3.1 + t * length * (1 - wind * 0.34 * t) + wave * t * wind * 0.7,
      ];
    });
    const width = 0.17 + random(2) * 0.14;
    context.fillStyle = [dark, base, light][i % 3];
    fillRibbon(context, points, (t) => width * (0.35 + 0.65 * Math.sin(Math.PI * t ** 0.8)));
    const [x, y] = points[points.length - 1];
    [
      [0.25, base],
      [0.16, "#fff6f2"],
      [0.08, dark],
    ].forEach(([radius, colour]) => {
      context.beginPath();
      context.arc(x, y, radius as number, 0, Math.PI * 2);
      context.fillStyle = colour as string;
      context.fill();
    });
  }
}

/** `close` goes from 0 (heads apart) to 1 (beaks touching). */
export function drawBird(
  context: CanvasRenderingContext2D,
  side: -1 | 1,
  { light, base, dark }: WingColours,
  time: number,
  close: number
) {
  const near = easeInOut(clamp01(close));
  const apart = (1 - near) * 0.75;
  const nod = Math.sin(time * 1.6) * 0.03 * near;
  context.save();
  context.scale(side, 1);

  const body = context.createLinearGradient(0, 1.4, 0.9, 3.9);
  body.addColorStop(0, "#fffaf6");
  body.addColorStop(0.42, "#fffaf6");
  body.addColorStop(0.72, light);
  body.addColorStop(1, base);
  context.fillStyle = body;
  context.beginPath();
  context.moveTo(0.02, 2.05);
  context.bezierCurveTo(0.5, 1.45, 1.3, 1.75, 1.22, 2.6);
  context.bezierCurveTo(1.16, 3.3, 0.7, 3.8, 0.3, 4.25);
  context.bezierCurveTo(0.06, 3.7, -0.02, 2.8, 0.02, 2.05);
  context.fill();

  // Short feathers on the breast.
  context.lineCap = "round";
  context.lineWidth = 0.035;
  context.strokeStyle = dark;
  context.globalAlpha = 0.4;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 3; i++) {
      const x = 0.26 + i * 0.27 + (row % 2) * 0.12 - row * 0.02;
      const y = 2.35 + row * 0.27;
      if (x > 1.08 - row * 0.1) continue;
      context.beginPath();
      context.arc(x, y, 0.1, 0.15 * Math.PI, 0.85 * Math.PI);
      context.stroke();
    }
  }
  context.globalAlpha = 1;

  // The neck is one half of the heart.
  const head: Point = [0.42 + apart, 0.12 - apart * 0.5 + nod];
  const lower = Array.from({ length: 13 }, (_, i) =>
    bezier([0.42, 2.35], [0.75, 1.75], [1.62, 1.15], [1.56, 0.2], i / 12)
  );
  const upper = Array.from({ length: 13 }, (_, i) =>
    bezier([1.56, 0.2], [1.5, -0.75], [0.62 + apart, -0.95], head, i / 12)
  );
  const neck = [...lower, ...upper.slice(1)];
  const cloth = context.createLinearGradient(0, -0.8, 0, 2.3);
  cloth.addColorStop(0, base);
  cloth.addColorStop(0.45, light);
  cloth.addColorStop(1, "#fffaf6");
  context.fillStyle = cloth;
  fillRibbon(context, neck, (t) => 0.86 * (1 - t) ** 1.7 + 0.27);

  // Head, crest, beak and a closed eye.
  context.save();
  context.translate(...head);
  context.rotate(-apart * 0.5);
  context.strokeStyle = dark;
  for (let i = 0; i < 3; i++) {
    const sway = Math.sin(time * 3 + i) * 0.06;
    context.beginPath();
    context.moveTo(0.1, -0.18);
    context.quadraticCurveTo(0.2 + i * 0.12, -0.62, 0.16 + i * 0.24 + sway, -0.92 + i * 0.16);
    context.lineWidth = 0.05;
    context.stroke();
    context.beginPath();
    context.arc(0.16 + i * 0.24 + sway, -0.92 + i * 0.16, 0.065, 0, Math.PI * 2);
    context.fillStyle = light;
    context.fill();
  }
  context.beginPath();
  context.moveTo(-0.17, -0.04);
  context.lineTo(-0.41, 0.36);
  context.lineTo(0.02, 0.2);
  context.closePath();
  context.fillStyle = "#ffc46b";
  context.fill();
  context.beginPath();
  context.ellipse(0, 0, 0.25, 0.22, 0.7, 0, Math.PI * 2);
  context.fillStyle = base;
  context.fill();
  context.beginPath();
  context.arc(-0.02, -0.03, 0.085, 0.1 * Math.PI, 0.95 * Math.PI);
  context.lineWidth = 0.04;
  context.strokeStyle = "#fff6f2";
  context.stroke();
  context.restore();
  context.restore();
}
