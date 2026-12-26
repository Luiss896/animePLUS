import React, { useEffect, useRef } from "react";

import { fitCanvas, useReducedMotion } from "@/renderer/lib/motion";

/** Distance between two dots of the screen, in pixels. */
const PITCH = 15;
const POINTER_RADIUS = 175;
const POINTER_DOT = 2.3;

/** A swell of dots crosses the page by itself, so it is never completely still. */
const SWELL_EVERY_MS = 11_000;
const SWELL_TRAVEL_MS = 6_500;
const SWELL_WIDTH = 190;
const SWELL_DOT = 1.7;

/** Ring that leaves from a click. */
const RING_MS = 750;
const RING_REACH = 460;
const RING_WIDTH = 46;

/** Same lean as `--slant`. */
const LEAN = 0.158;

type Ring = { x: number; y: number; start: number };

/** Kept outside the component: each page mounts its own field, the pointer does not jump. */
const pointer = { x: -999, y: -999, strength: 0 };

/**
 * The halftone screen of the paper, showing where the pointer is. Dots swell under
 * it, a ring leaves from every click and now and then a slow swell crosses the page.
 *
 * It sits behind the text and is drawn only where a dot has a size, so at rest it
 * costs nothing.
 */
export function InkField() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const still = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || still) return;

    const target = { x: pointer.x, y: pointer.y, inside: false };
    const rings: Ring[] = [];
    let frame = 0;
    let colour = "";
    let clean = true;
    let skipped = false;
    /** The colour follows the theme; asking for it on every frame would be wasteful. */
    let colourReadAt = -Infinity;

    const onMove = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      target.x = event.clientX - box.left;
      target.y = event.clientY - box.top;
      target.inside = target.x > 0 && target.y > 0;
      if (pointer.strength < 0.02) {
        pointer.x = target.x;
        pointer.y = target.y;
      }
    };
    const onLeave = () => {
      target.inside = false;
    };
    const onDown = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      rings.push({
        x: event.clientX - box.left,
        y: event.clientY - box.top,
        start: performance.now(),
      });
    };

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);

      pointer.x += (target.x - pointer.x) * 0.14;
      pointer.y += (target.y - pointer.y) * 0.14;
      pointer.strength += ((target.inside ? 1 : 0) - pointer.strength) * 0.07;
      while (rings.length > 0 && now - rings[0].start > RING_MS) rings.shift();

      const swellTime = now % SWELL_EVERY_MS;
      const swelling = swellTime < SWELL_TRAVEL_MS;
      const pointing = pointer.strength > 0.02;
      if (!swelling && !pointing && rings.length === 0) {
        if (!clean) {
          context.clearRect(0, 0, canvas.width, canvas.height);
          clean = true;
        }
        return;
      }

      // The swell is slow: every other frame is enough when nothing else moves.
      skipped = !skipped && !pointing && rings.length === 0;
      if (skipped) return;

      const { width, height } = fitCanvas(canvas);
      context.clearRect(0, 0, width, height);
      clean = false;
      if (now - colourReadAt > 500) {
        colour = getComputedStyle(document.documentElement).getPropertyValue("--accent-glow");
        colourReadAt = now;
      }

      const travel = width + height * LEAN + SWELL_WIDTH * 4;
      const swellAt = (swellTime / SWELL_TRAVEL_MS) * travel - SWELL_WIDTH * 2;

      // Two passes, one per opacity: thousands of single fills would be slow.
      const strong = new Path2D();
      const faint = new Path2D();
      for (let row = 0; row * PITCH < height + PITCH; row++) {
        const y = row * PITCH;
        const offset = row % 2 === 0 ? 0 : PITCH / 2;
        for (let x = offset; x < width + PITCH; x += PITCH) {
          let dot = 0;
          if (pointing) {
            const distance = Math.hypot(x - pointer.x, y - pointer.y);
            if (distance < POINTER_RADIUS) {
              dot = POINTER_DOT * pointer.strength * (1 - distance / POINTER_RADIUS) ** 1.4;
            }
          }
          for (const ring of rings) {
            const age = (now - ring.start) / RING_MS;
            const edge = Math.abs(
              Math.hypot(x - ring.x, y - ring.y) - RING_REACH * (1 - (1 - age) ** 2)
            );
            if (edge < RING_WIDTH) dot = Math.max(dot, 3.4 * (1 - age) * (1 - edge / RING_WIDTH));
          }
          if (dot > 0.25) {
            strong.moveTo(x + dot, y);
            strong.arc(x, y, dot, 0, Math.PI * 2);
          } else if (swelling) {
            const off = (x + y * LEAN - swellAt) / SWELL_WIDTH;
            const swell = SWELL_DOT * Math.exp(-off * off);
            if (swell > 0.25) {
              faint.moveTo(x + swell, y);
              faint.arc(x, y, swell, 0, Math.PI * 2);
            }
          }
        }
      }
      context.fillStyle = `hsl(${colour} / 0.27)`;
      context.fill(strong);
      context.fillStyle = `hsl(${colour} / 0.2)`;
      context.fill(faint);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      context.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [still]);

  return <canvas ref={canvasRef} aria-hidden="true" className="oa-ink-field" />;
}
