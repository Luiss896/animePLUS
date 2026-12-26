import React from "react";

import { seededRandom } from "@/renderer/lib/motion";

import { SceneCaption } from "./scene-caption";
import { SCENE_TIMES, type SceneProps } from "./scenes";
import { clamp01, easeInOut, easeOut, useScene } from "./use-scene";

/**
 * Zero Two: the legend of the birds with a single wing each, which can only fly
 * leaning on one another. A red one and a blue one circle, meet, and leave together.
 */

const LINE_AT = SCENE_TIMES["zero-two"].line;
const MEET_AT = 2.7;
/** They leave this long before the end. */
const LEAVING_LASTS = 2.4;
const RED = "#E8475F";
const BLUE = "#5B8DEF";
const FEATHERS = 34;

/** One half of the bird, facing us: half a body and its wing. `side` is -1 or 1. */
function drawHalf(
  context: CanvasRenderingContext2D,
  side: -1 | 1,
  colour: string,
  /** -1 (wing down) to 1 (wing up). */
  flap: number
): void {
  context.save();
  context.scale(side, 1);
  context.fillStyle = colour;

  // Wing: three layers of feathers, the long ones last to move.
  for (let layer = 0; layer < 3; layer++) {
    context.save();
    context.translate(5, -6);
    context.rotate(-flap * 0.62 - layer * 0.12 + 0.12);
    context.globalAlpha *= 1 - layer * 0.18;
    const reach = 118 - layer * 26;
    context.beginPath();
    context.moveTo(0, -4);
    context.bezierCurveTo(reach * 0.3, -40 + layer * 9, reach * 0.75, -34, reach, -8 - flap * 16);
    for (let feather = 0; feather < 5; feather++) {
      const from = reach * (1 - feather * 0.19);
      const to = reach * (1 - (feather + 1) * 0.19);
      context.quadraticCurveTo(from - 3, 22 - feather * 1.5, to, 7 + feather);
    }
    context.quadraticCurveTo(4, 16, 0, 12);
    context.closePath();
    context.fill();
    context.restore();
  }

  // Half of the head, of the body and of the tail.
  context.beginPath();
  context.moveTo(0, -34);
  context.bezierCurveTo(11, -34, 13, -20, 9, -14);
  context.bezierCurveTo(18, -2, 15, 22, 6, 34);
  context.lineTo(15, 66);
  context.lineTo(5, 57);
  context.lineTo(0, 70);
  context.closePath();
  context.fill();
  context.restore();
}

export function OneWingedBirds({ line, length, onEnd }: SceneProps) {
  const leaveAt = length - LEAVING_LASTS;
  const canvasRef = useScene(
    length,
    (context, time, { width, height }) => {
      const meetX = width / 2;
      const meetY = height * 0.44;
      const approach = easeInOut(time / MEET_AT);
      const apart = 1 - approach;
      const leaving = clamp01((time - leaveAt) / 1.5);
      const flap = Math.sin(time * (7.5 + leaving * 0.8));

      ([-1, 1] as const).forEach((side) => {
        // Alone, each one can only turn in circles that get smaller.
        const angle = apart * Math.PI * 2.1;
        const x = meetX + side * Math.cos(angle) * apart * width * 0.46;
        const y =
          meetY +
          Math.sin(angle) * apart * height * 0.3 +
          apart * height * 0.2 -
          flap * 7 -
          leaving ** 2 * height * 0.8;
        context.save();
        context.globalAlpha = clamp01(time * 3);
        context.translate(x, y);
        context.rotate(side * -apart * 0.9 + (time > MEET_AT ? 0 : Math.sin(time * 5) * 0.1));
        const scale = 1.15 * (1 - leaving * 0.45);
        context.scale(scale, scale);
        drawHalf(context, side, side === -1 ? RED : BLUE, flap);
        context.restore();
      });

      // The moment they touch: a ring, and feathers of both colours.
      const since = time - MEET_AT;
      if (since > 0) {
        const ring = easeOut(since / 0.8);
        context.globalAlpha = 1 - ring;
        context.lineWidth = 10 * (1 - ring);
        context.strokeStyle = "#FFC2CE";
        context.beginPath();
        context.arc(meetX, meetY, ring * 330, 0, Math.PI * 2);
        context.stroke();

        for (let i = 0; i < FEATHERS; i++) {
          const angle = seededRandom(i) * Math.PI * 2;
          const reach = easeOut(since / 1.1) * (90 + seededRandom(i + 100) * 260);
          const size = 7 + seededRandom(i + 200) * 9;
          context.save();
          context.globalAlpha = clamp01((length - 0.4 - time) / 1.4);
          context.translate(
            meetX + Math.cos(angle) * reach + Math.sin(since * 2 + i) * 16,
            meetY + Math.sin(angle) * reach * 0.7 + since ** 2 * 13
          );
          context.rotate(angle + Math.sin(since * 2.2 + i) * 0.8);
          context.beginPath();
          context.moveTo(-size, 0);
          context.quadraticCurveTo(0, -size * 0.5, size, 0);
          context.quadraticCurveTo(0, size * 0.5, -size, 0);
          context.fillStyle = i % 2 === 0 ? RED : BLUE;
          context.fill();
          context.restore();
        }
      }
      context.globalAlpha = 1;
    },
    onEnd
  );

  return (
    <>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <SceneCaption {...line} delay={LINE_AT} duration={length - LINE_AT - 0.7} />
    </>
  );
}
