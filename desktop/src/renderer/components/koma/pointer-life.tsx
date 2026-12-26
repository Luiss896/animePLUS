import { useEffect } from "react";

import { prefersReducedMotion } from "@/renderer/lib/motion";

/** Lean of a cover towards the pointer, in degrees, at its edge. */
const TILT = 7;
const IMPACT_LINES = 11;

/** Lines of impact, as a manga draws a hit, around the point that was pressed. */
function drawImpact(x: number, y: number): void {
  const burst = document.createElement("span");
  burst.className = "oa-impact";
  burst.setAttribute("aria-hidden", "true");
  burst.style.left = `${x}px`;
  burst.style.top = `${y}px`;
  const turn = Math.random() * 360;
  for (let i = 0; i < IMPACT_LINES; i++) {
    const line = document.createElement("i");
    line.style.setProperty("--turn", `${turn + (360 / IMPACT_LINES) * i + Math.random() * 14}deg`);
    line.style.setProperty("--reach", `${20 + Math.random() * 22}px`);
    burst.append(line);
  }
  document.body.append(burst);
  setTimeout(() => burst.remove(), 420);
}

/**
 * Everything that follows the pointer, from one listener: covers with `oa-tilt`
 * lean towards it, the panels of an `oa-parallax` drift with it, and pressing a
 * control draws lines of impact. Not in the player, where a click is a pause.
 */
export function PointerLife(): null {
  useEffect(() => {
    let tilted: HTMLElement | null = null;

    const release = () => {
      tilted?.style.removeProperty("--oa-tilt-x");
      tilted?.style.removeProperty("--oa-tilt-y");
      tilted = null;
    };

    const onMove = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || prefersReducedMotion()) return;

      const cover =
        event.target.closest<HTMLElement>(".oa-tilt") ??
        event.target.closest(".group")?.querySelector<HTMLElement>(".oa-tilt") ??
        null;
      if (cover !== tilted) release();
      if (cover) {
        const box = cover.getBoundingClientRect();
        const x = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
        const y = Math.max(0, Math.min(1, (event.clientY - box.top) / box.height));
        cover.style.setProperty("--oa-tilt-x", `${(0.5 - y) * 2 * TILT}deg`);
        cover.style.setProperty("--oa-tilt-y", `${(x - 0.5) * 2 * TILT}deg`);
        cover.style.setProperty("--oa-light-x", `${x * 100}%`);
        cover.style.setProperty("--oa-light-y", `${y * 100}%`);
        tilted = cover;
      }

      const scene = document.querySelector<HTMLElement>(".oa-parallax");
      scene?.style.setProperty("--oa-px", String(event.clientX / window.innerWidth - 0.5));
      scene?.style.setProperty("--oa-py", String(event.clientY / window.innerHeight - 0.5));
    };

    const onDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || prefersReducedMotion()) return;
      if (event.button !== 0 || event.target.closest(".oa-nav-player")) return;
      const control = event.target.closest("button, a, [role=menuitem], [role=option]");
      if (control && !control.matches(":disabled")) drawImpact(event.clientX, event.clientY);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.documentElement.addEventListener("pointerleave", release);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.documentElement.removeEventListener("pointerleave", release);
    };
  }, []);

  return null;
}
