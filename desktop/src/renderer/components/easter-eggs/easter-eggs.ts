import { useEffect } from "react";

import type { EasterEgg } from "@/shared/easter-eggs";

/**
 * Small homages hidden in the app. Each one is drawn from scratch around an idea of
 * its show (a spell, a machine, a legend): no artwork, footage or recording is used.
 */
const PLAY_EVENT = "animeplus:easter-egg";

/** Typed anywhere outside the player, search box included. Spaces do not count. */
const SECRET_WORDS: Array<[word: string, egg: EasterEgg]> = [
  ["frieren", "frieren"],
  ["elpsykongroo", "steins-gate"],
  ["steinsgate", "steins-gate"],
  ["steins;gate", "steins-gate"],
  ["1.048596", "steins-gate"],
  ["zerotwo", "zero-two"],
  ["002", "zero-two"],
  ["darling", "zero-two"],
];

const LONGEST_WORD = Math.max(...SECRET_WORDS.map(([word]) => word.length));

/** A pause this long means a new word has started. */
const TYPING_PAUSE_MS = 2000;

const SHOW_TITLES: Array<[title: RegExp, egg: EasterEgg]> = [
  [/\bfrieren\b/i, "frieren"],
  [/\bsteins\s*;?\s*gate\b/i, "steins-gate"],
  [/\bdarling in the franxx\b/i, "zero-two"],
];

export function playEasterEgg(egg: EasterEgg): void {
  window.dispatchEvent(new CustomEvent<EasterEgg>(PLAY_EVENT, { detail: egg }));
}

export function onEasterEgg(listener: (egg: EasterEgg) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<EasterEgg>).detail);
  window.addEventListener(PLAY_EVENT, handle);
  return () => window.removeEventListener(PLAY_EVENT, handle);
}

/** Listens for the secret words. Nothing typed is kept beyond the last few keys. */
export function useSecretWords(): void {
  useEffect(() => {
    let typed = "";
    let lastKeyAt = 0;

    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
      // Keys are commands in the player.
      if (document.querySelector(".oa-nav-player")) return;
      if (event.timeStamp - lastKeyAt > TYPING_PAUSE_MS) typed = "";
      lastKeyAt = event.timeStamp;
      if (event.key === " ") return;
      typed = (typed + event.key.toLowerCase()).slice(-LONGEST_WORD);
      const match = SECRET_WORDS.find(([word]) => typed.endsWith(word));
      if (!match) return;
      typed = "";
      playEasterEgg(match[1]);
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

/** The page of these shows greets you, the first time you open it after a launch. */
const greeted = new Set<EasterEgg>();
const GREETING_DELAY_MS = 900;

export function useShowGreeting(title: string | undefined): void {
  const egg = title ? SHOW_TITLES.find(([pattern]) => pattern.test(title))?.[1] : undefined;

  useEffect(() => {
    if (!egg || greeted.has(egg)) return;
    const timer = setTimeout(() => {
      greeted.add(egg);
      playEasterEgg(egg);
    }, GREETING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [egg]);
}
