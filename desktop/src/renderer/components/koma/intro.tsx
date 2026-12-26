import React, { useEffect, useState } from "react";

import { Logo } from "@/renderer/components/koma/logo";
import { prefersReducedMotion } from "@/renderer/lib/motion";

/** Must outlast the animations of `.oa-intro` in the stylesheet. */
const INTRO_MS = 1700;

/**
 * Opening, once per launch: the name is stamped on the page, then the page is cut
 * in two and the app is underneath. It never blocks a click.
 */
export function Intro() {
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setPlaying(false), INTRO_MS);
    return () => clearTimeout(timer);
  }, [playing]);

  if (!playing) return null;
  return (
    <div aria-hidden="true" className="oa-intro">
      <span className="oa-intro-half oa-intro-violet" />
      <span className="oa-intro-half" />
      <span className="oa-intro-half oa-intro-violet oa-intro-right" />
      <span className="oa-intro-half oa-intro-right" />
      <span className="oa-intro-logo">
        <Logo />
      </span>
    </div>
  );
}
