import { clamp01, easeOutBack } from "./use-scene";

export interface WingColours {
  light: string;
  base: string;
  dark: string;
}

export const RED: WingColours = { light: "#ff8c98", base: "#e8283f", dark: "#7d0a22" };
export const BLUE: WingColours = { light: "#a9d2ff", base: "#3f83ee", dark: "#143a92" };

const RAD = Math.PI / 180;

interface Row {
  count: number;
  /** Where the feathers start, from the shoulder (0) through the elbow (1) to the wrist (2). */
  from: number;
  to: number;
  /** Degrees: 0 points outwards, -90 up, 90 down. */
  angleFrom: number;
  angleTo: number;
  lengthFrom: number;
  lengthTo: number;
  width: number;
  shade: number;
}

/** From the back to the front: long flight feathers first, then the short ones over them. */
const ROWS: Row[] = [
  {
    count: 11,
    from: 1.55,
    to: 2,
    angleFrom: 26,
    angleTo: -74,
    lengthFrom: 3,
    lengthTo: 3.7,
    width: 0.4,
    shade: 0,
  },
  {
    count: 10,
    from: 0.25,
    to: 1.6,
    angleFrom: 78,
    angleTo: 30,
    lengthFrom: 1.9,
    lengthTo: 2.9,
    width: 0.42,
    shade: 0,
  },
  {
    count: 12,
    from: 0.3,
    to: 2,
    angleFrom: 70,
    angleTo: -52,
    lengthFrom: 1.25,
    lengthTo: 1.9,
    width: 0.34,
    shade: 1,
  },
  {
    count: 12,
    from: 0.15,
    to: 2,
    angleFrom: 62,
    angleTo: -40,
    lengthFrom: 0.7,
    lengthTo: 1.05,
    width: 0.3,
    shade: 2,
  },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Three shades of one feather, drawn pointing right, one unit long and stamped many times. */
export function featherSprites({ light, base, dark }: WingColours): HTMLCanvasElement[] {
  const shades: Array<[string, string]> = [
    [dark, base],
    [base, light],
    [base, "#ffffff"],
  ];
  return shades.map(([root, tip]) => {
    const sprite = document.createElement("canvas");
    sprite.width = 420;
    sprite.height = 84;
    const context = sprite.getContext("2d");
    if (!context) return sprite;
    const fill = context.createLinearGradient(0, 0, 420, 0);
    fill.addColorStop(0, root);
    fill.addColorStop(0.55, base);
    fill.addColorStop(1, tip);
    context.beginPath();
    context.moveTo(2, 42);
    context.bezierCurveTo(70, 2, 280, 0, 416, 34);
    context.bezierCurveTo(400, 58, 330, 74, 240, 80);
    // A notch, as in a feather that has flown a lot.
    context.lineTo(226, 70);
    context.lineTo(204, 81);
    context.bezierCurveTo(120, 80, 40, 66, 2, 42);
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    context.lineWidth = 2.5;
    context.strokeStyle = dark;
    context.globalAlpha = 0.55;
    context.stroke();
    context.beginPath();
    context.moveTo(4, 42);
    context.quadraticCurveTo(220, 32, 400, 38);
    context.stroke();
    return sprite;
  });
}

/**
 * One wing seen from behind, opening to the right; mirror the canvas for the other one.
 * `unit` is the size of the forearm more or less, `open` goes from 0 (folded) to 1.
 */
export function drawWing(
  context: CanvasRenderingContext2D,
  sprites: HTMLCanvasElement[],
  unit: number,
  open: number,
  beat: number
): void {
  const arm = easeOutBack(clamp01(open * 1.5));
  const joints: Array<[number, number]> = [
    [0, 0],
    [lerp(0.35, 1.25, arm) * unit, lerp(-0.5, -1.15 - beat * 0.22, arm) * unit],
    [lerp(0.5, 2.7, arm) * unit, lerp(-1.1, -1.75 - beat * 0.5, arm) * unit],
  ];

  for (const row of ROWS) {
    for (let i = 0; i < row.count; i++) {
      const share = i / (row.count - 1);
      const place = lerp(row.from, row.to, share);
      const bone = Math.min(1, Math.floor(place));
      const [ax, ay] = joints[bone];
      const [bx, by] = joints[bone + 1];
      const x = lerp(ax, bx, place - bone);
      const y = lerp(ay, by, place - bone);
      // The feathers near the body open first, the tip of the wing last.
      const spread = easeOutBack(clamp01(open * 1.9 - (place / 2) * 0.9));
      const angle =
        lerp(96, lerp(row.angleFrom, row.angleTo, share), spread) - beat * (4 + place * 7);
      const length = lerp(row.lengthFrom, row.lengthTo, share) * unit * lerp(0.62, 1, spread);
      const width = row.width * unit * lerp(0.7, 1.35, spread);
      context.save();
      context.translate(x, y);
      context.rotate(angle * RAD);
      context.drawImage(sprites[row.shade], 0, -width / 2, length, width);
      context.restore();
    }
  }
}
