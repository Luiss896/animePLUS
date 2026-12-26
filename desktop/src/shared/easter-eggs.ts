export const EASTER_EGGS = ["frieren", "steins-gate", "zero-two"] as const;

export type EasterEgg = (typeof EASTER_EGGS)[number];

/** File names found in the folder where the person puts their own sounds. */
export interface EasterEggSounds {
  song: string | null;
  lines: string[];
}
