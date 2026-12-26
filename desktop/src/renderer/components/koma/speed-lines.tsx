import React, { useEffect, useRef } from "react";

import { fitCanvas, prefersReducedMotion, seededRandom } from "@/renderer/lib/motion";

/** Anime is drawn "on twos": twelve drawings a second read as hand-made, sixty do not. */
const DRAWINGS_PER_SECOND = 12;
const LINES = 130;

/** Lines of concentration around an empty centre, redrawn like the frames of a cartoon. */
export function SpeedLines({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let drawing = 0;
    const draw = () => {
      const { width, height } = fitCanvas(canvas);
      context.clearRect(0, 0, width, height);
      const centreX = width / 2;
      const centreY = height / 2;
      const outer = Math.hypot(centreX, centreY) + 20;
      context.fillStyle = "rgb(255 255 255 / 0.13)";
      context.beginPath();
      for (let i = 0; i < LINES; i++) {
        const seed = drawing * LINES + i;
        const angle = ((i + seededRandom(seed)) / LINES) * Math.PI * 2;
        const half = 0.003 + seededRandom(seed + 0.3) * 0.009;
        // Each line is a needle: its point is near the centre, its base off the screen.
        const inner = 0.52 + seededRandom(seed + 0.7) * 0.4;
        context.moveTo(
          centreX + Math.cos(angle) * centreX * inner,
          centreY + Math.sin(angle) * centreY * inner
        );
        context.lineTo(
          centreX + Math.cos(angle - half) * outer,
          centreY + Math.sin(angle - half) * outer
        );
        context.lineTo(
          centreX + Math.cos(angle + half) * outer,
          centreY + Math.sin(angle + half) * outer
        );
      }
      context.fill();
      drawing = (drawing + 1) % 24;
    };

    draw();
    if (prefersReducedMotion()) return;
    const timer = setInterval(draw, 1000 / DRAWINGS_PER_SECOND);
    return () => clearInterval(timer);
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
