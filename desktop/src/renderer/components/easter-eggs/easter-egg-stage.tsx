import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import type { EasterEgg } from "@/shared/easter-eggs";

import { DivergenceMeter } from "./divergence-meter";
import { playSceneSound, prepareScene } from "./easter-egg-sound";
import { onEasterEgg, useSecretWords } from "./easter-eggs";
import { FlowerField } from "./flower-field";
import type { SceneLine, SceneProps } from "./scenes";
import { PairedBirdsScene } from "./paired-birds-scene";

const SCENES: Record<EasterEgg, React.ComponentType<SceneProps>> = {
  frieren: FlowerField,
  "steins-gate": DivergenceMeter,
  "zero-two": PairedBirdsScene,
};

/** Plays the easter eggs over the app, one at a time. They never take a click. */
export function EasterEggStage() {
  const [playing, setPlaying] = useState<{
    egg: EasterEgg;
    line: SceneLine;
    length: number;
  } | null>(null);
  /** From the call to the end of the scene: a second call meanwhile does nothing. */
  const busyRef = useRef(false);
  const stopSoundRef = useRef<() => void>(() => undefined);
  const { pathname } = useLocation();

  useSecretWords();
  useEffect(
    () =>
      onEasterEgg((egg) => {
        // Her colours stay until she is called again, or until the app is closed.
        if (egg === "zero-two") document.documentElement.toggleAttribute("data-zero-two");
        if (busyRef.current) return;
        busyRef.current = true;
        void prepareScene(egg).then((scene) => {
          // An episode may have started in the meantime.
          if (!busyRef.current) return;
          setPlaying({ egg, line: scene.line, length: scene.length });
          stopSoundRef.current = playSceneSound(egg, scene);
        });
      }),
    []
  );

  /** The sound ends by itself: a line may still be finishing. */
  const end = useCallback(() => {
    busyRef.current = false;
    setPlaying(null);
  }, []);

  // An episode is starting: leave the screen to it.
  useEffect(() => {
    if (pathname !== "/watch") return;
    stopSoundRef.current();
    end();
  }, [end, pathname]);

  if (!playing) return null;
  const Scene = SCENES[playing.egg];
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[200] overflow-hidden">
      <Scene line={playing.line} length={playing.length} onEnd={end} />
    </div>
  );
}
