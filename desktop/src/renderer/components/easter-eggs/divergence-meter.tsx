import React, { useEffect, useState } from "react";

import { prefersReducedMotion } from "@/renderer/lib/motion";

import { SceneCaption } from "./scene-caption";
import { SCENE_TIMES, type SceneProps } from "./scenes";

/**
 * Steins;Gate: the meter that shows on which world line you are. It rolls through
 * the others and stops on the only one where everybody is saved.
 */

const STEINS_GATE = "1.048596";
const LINE_AT = SCENE_TIMES["steins-gate"].line;
const ROLL_MS = 1100;
const STEP_MS = 230;
const REDRAW_MS = 55;

export function DivergenceMeter({ line, length, onEnd }: SceneProps) {
  const ms = length * 1000;
  const [elapsed, setElapsed] = useState(() => (prefersReducedMotion() ? ms / 2 : 0));

  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => {
      if (!prefersReducedMotion()) setElapsed(performance.now() - start);
    }, REDRAW_MS);
    const end = setTimeout(onEnd, ms);
    return () => {
      clearInterval(timer);
      clearTimeout(end);
    };
  }, [ms, onEnd]);

  const settledAt = ROLL_MS + STEP_MS * STEINS_GATE.length;
  const settled = elapsed >= settledAt;

  return (
    <div className="oa-divergence" style={{ animationDuration: `${ms}ms` }}>
      <div className="oa-divergence-meter" data-settled={settled || undefined}>
        {STEINS_GATE.split("").map((digit, i) => {
          const stopped = elapsed >= ROLL_MS + STEP_MS * i;
          const shown = stopped || digit === "." ? digit : String(Math.floor(Math.random() * 10));
          return (
            <span key={i} className="oa-nixie" data-stopped={stopped || undefined}>
              {/* The digits that are off are still there, behind the one that is lit. */}
              <span className="oa-nixie-off">{digit === "." ? "" : "8"}</span>
              <span className="oa-nixie-on">{shown}</span>
            </span>
          );
        })}
      </div>
      <SceneCaption {...line} delay={LINE_AT} duration={length - LINE_AT - 0.55} />
    </div>
  );
}
