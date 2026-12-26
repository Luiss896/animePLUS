import { type RefObject, useEffect, useRef } from "react";

import { fitCanvas, prefersReducedMotion } from "@/renderer/lib/motion";

type DrawScene = (
  context: CanvasRenderingContext2D,
  /** Seconds since the start. */
  time: number,
  size: { width: number; height: number }
) => void;

/** Draws a scene on a canvas for a number of seconds, then calls `onEnd`. */
export function useScene(seconds: number, draw: DrawScene, onEnd: () => void) {
  const canvasRef: RefObject<HTMLCanvasElement> = useRef(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const still = prefersReducedMotion();
    const start = performance.now();
    let frame = 0;

    const step = (now: number) => {
      const time = (now - start) / 1000;
      if (canvas && context && !still) {
        const size = fitCanvas(canvas);
        context.clearRect(0, 0, size.width, size.height);
        drawRef.current(context, time, size);
      }
      if (time >= seconds) onEnd();
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [onEnd, seconds]);

  return canvasRef;
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function easeOut(value: number): number {
  return 1 - (1 - clamp01(value)) ** 3;
}

export function easeInOut(value: number): number {
  const x = clamp01(value);
  return x * x * (3 - 2 * x);
}

/** Goes a little past the end and comes back, like something opening. */
export function easeOutBack(value: number): number {
  const x = clamp01(value) - 1;
  return 1 + 2.7 * x ** 3 + 1.7 * x ** 2;
}
