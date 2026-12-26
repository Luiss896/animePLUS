import React, { useMemo, useRef } from "react";

import { seededRandom } from "@/renderer/lib/motion";

import { SceneCaption } from "./scene-caption";
import { SCENE_TIMES, type SceneProps } from "./scenes";
import { clamp01, easeInOut, easeOut, useScene } from "./use-scene";
import {
  createMorning,
  createNight,
  createHeart,
  createPanel,
  createPetals,
  type Size,
} from "./paired-birds-backdrops";
import { drawBird, drawTail } from "./paired-birds";
import { BLUE, drawWing, featherSprites, RED } from "./bird-wings";

/**
 * An original scene about two who can only fly together. A red half and a blue half
 * collide on a heart; two lights chase each other through the night; when they touch it
 * is morning, and they are two birds with one wing each. Then the blossoms take
 * everything away.
 */

const LINE_AT = SCENE_TIMES["zero-two"].line;
const IMPACT_AT = 0.24;
const SPLIT_AT = 0.95;
const NIGHT_AT = 1.0;
const MEET_AT = 2.72;
/** The blossoms uncover the app in the last moments. */
const UNCOVER_LASTS = 1.15;

/** Same lean as `--slant`. */
const LEAN = 0.158;
const TRAIL_POINTS = 30;
const PETALS = 150;

interface Art {
  key: string;
  heart: HTMLCanvasElement;
  red: HTMLCanvasElement;
  blue: HTMLCanvasElement;
  night: HTMLCanvasElement;
  morning: HTMLCanvasElement;
}

/** The parts of the picture that do not move are painted once for each window size. */
function paintArt(size: Size): Art {
  return {
    key: `${size.width}x${size.height}`,
    heart: createHeart(size),
    red: createPanel(size, ["#ff4059", "#b80f2e"], 1),
    blue: createPanel(size, ["#4b93ff", "#1746b0"], -1),
    night: createNight(size),
    morning: createMorning(size),
  };
}

/** Shakes after a hit and calms down. */
function shake(since: number, strength: number): [number, number] {
  if (since < 0 || since > 0.5) return [0, 0];
  const left = strength * (1 - since / 0.5) ** 2;
  return [Math.sin(since * 95) * left, Math.cos(since * 78) * left];
}

/** Keeps what is drawn on one side of the slanted line through the middle. */
function clipHalf(context: CanvasRenderingContext2D, { width, height }: Size, side: -1 | 1) {
  const tilt = (height / 2) * LEAN * 1.6;
  const far = side * width * 2;
  context.beginPath();
  context.moveTo(width / 2 + tilt * 2, -height / 2);
  context.lineTo(width / 2 + far, -height / 2);
  context.lineTo(width / 2 + far, height * 1.5);
  context.lineTo(width / 2 - tilt * 2, height * 1.5);
  context.closePath();
  context.clip();
}

/** The two halves: they slam shut, show the heart and slide away up and down. */
function drawCollision(context: CanvasRenderingContext2D, art: Art, time: number, size: Size) {
  const { width, height } = size;
  const shut = clamp01(time / IMPACT_AT) ** 2.4;
  const parted = clamp01((time - SPLIT_AT) / 0.34) ** 2.2;
  const [shakeX, shakeY] = shake(time - IMPACT_AT, 20);

  ([-1, 1] as const).forEach((side) => {
    context.save();
    context.translate(
      side * (1 - shut) * width * 0.62 + shakeX - side * parted * height * 1.3 * LEAN * 1.6,
      shakeY + side * parted * height * 1.35
    );
    clipHalf(context, size, side);
    context.drawImage(side === -1 ? art.red : art.blue, -30, -30, width + 60, height + 60);
    if (time > IMPACT_AT) {
      const grown = 1.28 - 0.28 * easeOut((time - IMPACT_AT) / 0.16) + (time - IMPACT_AT) * 0.05;
      context.translate(width / 2, height / 2);
      context.scale(grown, grown);
      context.drawImage(art.heart, -width / 2, -height / 2, width, height);
    }
    context.restore();
  });

  const flash = 1 - clamp01((time - IMPACT_AT) / 0.16);
  if (time > IMPACT_AT && flash > 0) {
    context.fillStyle = `rgb(255 255 255 / ${flash})`;
    context.fillRect(0, 0, width, height);
  }
}

/** Where each light is: circles that get smaller and faster until they are one. */
function lightAt(side: -1 | 1, time: number, { width, height }: Size): [number, number] {
  const share = clamp01((time - NIGHT_AT) / (MEET_AT - NIGHT_AT));
  const angle = share ** 1.35 * Math.PI * 3.6 + (side === 1 ? Math.PI : 0);
  const reach = (1 - share) ** 0.85;
  return [
    width / 2 + Math.cos(angle) * reach * width * 0.4,
    height * 0.46 + Math.sin(angle) * reach * height * 0.24 + (1 - share) ** 1.4 * height * 0.5,
  ];
}

function drawChase(context: CanvasRenderingContext2D, art: Art, time: number, size: Size) {
  const { width, height } = size;
  const share = clamp01((time - NIGHT_AT) / (MEET_AT - NIGHT_AT));
  const zoom = 1 + share ** 2 * 0.35;
  context.drawImage(
    art.night,
    (width * (1 - zoom)) / 2,
    (height * (1 - zoom)) / 2,
    width * zoom,
    height * zoom
  );

  context.save();
  context.globalCompositeOperation = "lighter";
  // The sky is pulled towards the point where they will meet.
  context.lineCap = "butt";
  for (let i = 0; i < 70; i++) {
    const angle = seededRandom(i + 5) * Math.PI * 2;
    const journey = (seededRandom(i + 9) + share * (1.2 + seededRandom(i)) * 1.1) % 1;
    const from = (1 - journey) * width * 0.75 + 40;
    const length = (20 + share * 130) * (1 - journey * 0.6);
    context.strokeStyle = i % 2 ? "rgb(255 90 120 / 0.4)" : "rgb(100 160 255 / 0.4)";
    context.lineWidth = 1.4;
    context.beginPath();
    context.moveTo(width / 2 + Math.cos(angle) * from, height * 0.46 + Math.sin(angle) * from);
    context.lineTo(
      width / 2 + Math.cos(angle) * (from + length),
      height * 0.46 + Math.sin(angle) * (from + length)
    );
    context.stroke();
  }

  ([-1, 1] as const).forEach((side) => {
    const colour = side === -1 ? "255 50 84" : "64 140 255";
    for (let i = TRAIL_POINTS; i > 0; i--) {
      const [x, y] = lightAt(side, time - i * 0.017, size);
      const [nextX, nextY] = lightAt(side, time - (i - 1) * 0.017, size);
      const fresh = 1 - i / TRAIL_POINTS;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(nextX, nextY);
      context.strokeStyle = `rgb(${colour} / ${fresh * 0.5})`;
      context.lineWidth = fresh * height * 0.05;
      context.stroke();
      context.strokeStyle = `rgb(255 235 240 / ${fresh * 0.75})`;
      context.lineWidth = fresh * height * 0.011;
      context.stroke();
    }
    const [x, y] = lightAt(side, time, size);
    const radius = height * (0.1 + share * 0.07);
    const glow = context.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, "rgb(255 255 255 / 1)");
    glow.addColorStop(0.22, `rgb(${colour} / 0.85)`);
    glow.addColorStop(1, `rgb(${colour} / 0)`);
    context.fillStyle = glow;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  });
  context.restore();
}

function drawMorning(
  context: CanvasRenderingContext2D,
  art: Art,
  feathers: { red: HTMLCanvasElement[]; blue: HTMLCanvasElement[] },
  time: number,
  size: Size
) {
  const { width, height } = size;
  const since = time - MEET_AT;
  const [shakeX, shakeY] = shake(since, 12);
  // The camera never stops moving back.
  const zoom = 1.16 - 0.13 * easeOut(since / 1.6) - since * 0.006;
  const middleX = width / 2;
  const sunY = height * 0.44;

  context.save();
  context.translate(middleX + shakeX, sunY + shakeY);
  context.scale(zoom, zoom);
  context.translate(-middleX, -sunY);
  context.drawImage(art.morning, 0, 0, width, height);

  // Rays that turn slowly around the sun.
  context.save();
  context.translate(middleX, sunY);
  context.rotate(since * 0.07);
  context.fillStyle = "rgb(255 255 255 / 0.17)";
  for (let i = 0; i < 16; i++) {
    context.rotate((Math.PI * 2) / 16);
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(width, -width * 0.055);
    context.lineTo(width, width * 0.055);
    context.fill();
  }
  context.restore();

  const unit = height * 0.098;
  const rise = (1 - easeOut(since / 0.9)) * height * 0.14;
  const topY = height * 0.4 + rise + Math.sin(since * 1.5) * height * 0.006;
  const beat = Math.sin(since * 2.1 - 0.9) * clamp01((since - 0.9) / 0.8);
  const open = clamp01((since - 0.05) / 1.05);
  const wind = 0.42 + 0.4 * easeInOut(since / 1.2) + Math.sin(since * 1.1) * 0.08;
  const sides = [
    { side: -1, sprites: feathers.red, colours: RED },
    { side: 1, sprites: feathers.blue, colours: BLUE },
  ] as const;

  sides.forEach(({ side, sprites, colours }) => {
    context.save();
    context.translate(middleX, topY);
    context.scale(unit, unit);
    drawTail(context, side, colours, since, wind);
    context.restore();
    context.save();
    context.translate(middleX + side * unit * 0.7, topY + unit * 2.4);
    context.scale(side, 1);
    drawWing(context, sprites, height * 0.112, open, beat);
    context.restore();
  });
  sides.forEach(({ side, colours }) => {
    context.save();
    context.translate(middleX, topY);
    context.scale(unit, unit);
    drawBird(context, side, colours, since, (since - 0.5) / 1);
    context.restore();
  });
  context.restore();
}

function drawPetals(
  context: CanvasRenderingContext2D,
  sprites: HTMLCanvasElement[],
  time: number,
  length: number,
  { width, height }: Size
) {
  const since = time - MEET_AT;
  const storm = clamp01((time - (length - UNCOVER_LASTS - 0.5)) / 0.9);
  for (let i = 0; i < PETALS; i++) {
    const random = (n: number) => seededRandom(i * 3.7 + n);
    const near = random(1) ** 2.2;
    // Most of them only come for the storm.
    if (i > 70 && storm === 0) continue;
    const speed = (0.12 + near * 0.3 + random(2) * 0.1) * width;
    const travelled = since * speed + storm ** 2 * width * (0.25 + random(3) * 0.3);
    const span = width * 1.3;
    const x = ((random(4) * span + travelled) % span) - width * 0.15;
    const fall = since * height * (0.05 + near * 0.09);
    const y =
      ((random(5) * height * 1.2 + fall) % (height * 1.2)) -
      height * 0.1 +
      Math.sin(since * 2 + i) * 16;
    const petal = (11 + near * 46) * (i > 70 ? 1.25 : 1);
    context.save();
    context.globalAlpha =
      clamp01(since * 3) * (i > 70 ? storm : 1) * clamp01((length - time) / 0.4) * 0.95;
    context.translate(x, y);
    context.rotate(since * (1 + random(6) * 2) + i);
    context.scale(1, 0.3 + Math.abs(Math.sin(since * (1.6 + random(7)) + i)) * 0.7);
    context.drawImage(sprites[i % 3], -petal / 2, -petal * 0.42, petal, petal * 0.84);
    context.restore();
  }
}

/** Erases the picture behind a leaning edge that crosses the screen with the wind. */
function uncover(context: CanvasRenderingContext2D, share: number, { width, height }: Size) {
  const lean = height * LEAN;
  const edge = easeInOut(share) * (width + lean * 2 + 120) - lean - 60;
  context.save();
  context.globalCompositeOperation = "destination-out";
  context.beginPath();
  context.moveTo(-10, -10);
  context.lineTo(edge + lean, -10);
  context.lineTo(edge - lean, height + 10);
  context.lineTo(-10, height + 10);
  context.fill();
  context.restore();
  if (share >= 1) return;
  context.beginPath();
  context.moveTo(edge + lean, -10);
  context.lineTo(edge + lean + 26, -10);
  context.lineTo(edge - lean + 26, height + 10);
  context.lineTo(edge - lean, height + 10);
  context.fillStyle = "#e8283f";
  context.fill();
  context.beginPath();
  context.moveTo(edge + lean + 26, -10);
  context.lineTo(edge + lean + 40, -10);
  context.lineTo(edge - lean + 40, height + 10);
  context.lineTo(edge - lean + 26, height + 10);
  context.fillStyle = "#3f83ee";
  context.fill();
}

export function PairedBirdsScene({ line, length, onEnd }: SceneProps) {
  const artRef = useRef<Art | null>(null);
  const petals = useMemo(createPetals, []);
  const feathers = useMemo(() => ({ red: featherSprites(RED), blue: featherSprites(BLUE) }), []);

  const canvasRef = useScene(
    length,
    (context, time, size) => {
      const { width, height } = size;
      if (width === 0 || height === 0) return;
      if (artRef.current?.key !== `${width}x${height}`) artRef.current = paintArt(size);
      const art = artRef.current;

      if (time >= MEET_AT) {
        drawMorning(context, art, feathers, time, size);
        uncover(context, clamp01((time - (length - UNCOVER_LASTS)) / (UNCOVER_LASTS - 0.2)), size);
        drawPetals(context, petals, time, length, size);
      } else if (time >= SPLIT_AT) {
        drawChase(context, art, time, size);
      }
      if (time < SPLIT_AT + 0.34) drawCollision(context, art, time, size);

      const flash =
        time < MEET_AT
          ? clamp01((time - MEET_AT + 0.12) / 0.12)
          : 1 - clamp01((time - MEET_AT) / 0.55);
      if (flash > 0) {
        context.fillStyle = `rgb(255 255 255 / ${flash})`;
        context.fillRect(0, 0, width, height);
      }
    },
    onEnd
  );

  return (
    <>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <SceneCaption {...line} delay={LINE_AT} duration={length - LINE_AT - 0.95} />
    </>
  );
}
