import React, { useMemo } from "react";

import { seededRandom } from "@/renderer/lib/motion";

import { SceneCaption } from "./scene-caption";
import { SCENE_TIMES, type SceneProps } from "./scenes";
import { clamp01, easeOut, easeOutBack, useScene } from "./use-scene";

/**
 * Frieren: the spell that makes a field of flowers, the least useful one she knows
 * and the one she is fondest of. The field spreads from the middle, then the wind
 * takes the petals.
 */

const LINE_AT = SCENE_TIMES.frieren.line;
const FLOWERS = 150;
const PETALS = 70;
/** The wind comes this long before the end. */
const WIND_LASTS = 3.3;

/** Outer and inner blue of the petals, from the darkest at the back to the lightest. */
const BLUES: Array<[string, string]> = [
  ["#3E63B8", "#6F93E0"],
  ["#5C86DB", "#93B4F2"],
  ["#86ACF4", "#C3D7FC"],
];
const SPRITE = 96;

/** One flower seen from above. Drawn once per blue and stamped many times. */
function flowerSprite([outer, inner]: [string, string]): HTMLCanvasElement {
  const sprite = document.createElement("canvas");
  sprite.width = SPRITE;
  sprite.height = SPRITE;
  const context = sprite.getContext("2d");
  if (!context) return sprite;
  context.translate(SPRITE / 2, SPRITE / 2);
  for (let petal = 0; petal < 5; petal++) {
    context.save();
    context.rotate((petal / 5) * Math.PI * 2);
    context.beginPath();
    context.moveTo(0, 0);
    context.bezierCurveTo(-24, -14, -20, -42, -4, -44);
    context.quadraticCurveTo(0, -38, 4, -44);
    context.bezierCurveTo(20, -42, 24, -14, 0, 0);
    context.fillStyle = outer;
    context.fill();
    context.beginPath();
    context.ellipse(0, -20, 7, 15, 0, 0, Math.PI * 2);
    context.fillStyle = inner;
    context.fill();
    context.restore();
  }
  context.beginPath();
  context.arc(0, 0, 7, 0, Math.PI * 2);
  context.fillStyle = "#FBF3CF";
  context.fill();
  return sprite;
}

export function FlowerField({ line, length, onEnd }: SceneProps) {
  const windAt = length - WIND_LASTS;
  const sprites = useMemo(() => BLUES.map(flowerSprite), []);
  const flowers = useMemo(
    () =>
      Array.from({ length: FLOWERS }, (_, i) => {
        // From the back to the front, so that near flowers cover far ones.
        const depth = i / FLOWERS;
        const x = seededRandom(i);
        return {
          x,
          depth,
          height: 200 - depth * 150 + seededRandom(i + 0.4) * 55,
          size: 20 + depth * 30 + seededRandom(i + 0.2) * 8,
          turn: seededRandom(i + 0.6) * Math.PI,
          phase: seededRandom(i + 0.8) * Math.PI * 2,
          delay: 0.2 + Math.abs(x - 0.5) * 2.6 + seededRandom(i + 0.9) * 0.4,
        };
      }),
    []
  );

  const canvasRef = useScene(
    length,
    (context, time, { width, height }) => {
      const gust = clamp01((time - windAt) / 1.2);

      for (const flower of flowers) {
        const grown = easeOut((time - flower.delay) / 0.9);
        if (grown <= 0) continue;
        const bloom = easeOutBack((time - flower.delay - 0.35) / 0.6);
        const blownAway = clamp01((time - windAt - 0.3 - flower.x * 1.5) / 0.9);
        const sway =
          Math.sin(time * 1.7 + flower.phase + flower.x * 5) * (5 + gust * 6) + gust * 26;
        const x = flower.x * (width + 80) - 40;
        const headX = x + sway * (flower.height / 160) * grown;
        const headY = height + 10 - flower.height * grown * (1 - blownAway * 0.5);

        context.globalAlpha = 1 - blownAway;
        context.beginPath();
        context.moveTo(x, height + 10);
        context.quadraticCurveTo(x, height - flower.height * 0.5, headX, headY);
        context.lineWidth = 1.5 + flower.depth * 2;
        context.strokeStyle = flower.depth > 0.5 ? "#4F7A5C" : "#345644";
        context.stroke();

        if (bloom > 0) {
          const size = flower.size * bloom * 1.25;
          context.save();
          context.translate(headX, headY);
          context.rotate(flower.turn + sway * 0.01);
          context.drawImage(
            sprites[Math.min(2, Math.floor(flower.depth * 3))],
            -size / 2,
            -size / 2,
            size,
            size
          );
          context.restore();
        }
      }

      for (let i = 0; i < PETALS; i++) {
        const x = seededRandom(i + 500);
        const age = time - windAt + 1.6 - x * 0.4 - seededRandom(i + 600) * 1.8;
        if (age <= 0) continue;
        const speed = 130 + seededRandom(i + 700) * 190;
        const size = 5 + seededRandom(i + 800) * 6;
        context.save();
        context.globalAlpha = clamp01(age * 3) * clamp01((length - 0.3 - time) / 0.9);
        context.translate(
          x * width - 120 + age * speed,
          height - 90 - seededRandom(i + 900) * 90 - age * speed * 0.55 + Math.sin(age * 3 + i) * 22
        );
        context.rotate(age * 2.4 + i);
        // Seen thinner and wider as it turns in the air.
        context.scale(1, 0.35 + Math.abs(Math.sin(age * 4 + i)) * 0.65);
        context.beginPath();
        context.ellipse(0, 0, size, size * 0.62, 0, 0, Math.PI * 2);
        context.fillStyle = BLUES[i % 3][i % 2];
        context.fill();
        context.restore();
      }
      context.globalAlpha = 1;
    },
    onEnd
  );

  return (
    <>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <SceneCaption {...line} delay={LINE_AT} duration={length - LINE_AT - 2.3} />
    </>
  );
}
