import type { EasterEgg } from "@/shared/easter-eggs";

export interface SceneLine {
  title: string;
  note?: string;
}

export interface SceneProps {
  line: SceneLine;
  /** Seconds: longer than usual when the line needs it. */
  length: number;
  onEnd: () => void;
}

/**
 * Seconds from the start: how long a scene lasts, unless its line is longer, and when
 * the line is said. Pictures, music and lines all follow these.
 */
export const SCENE_TIMES: Record<EasterEgg, { length: number; line: number }> = {
  frieren: { length: 8.5, line: 1.6 },
  "steins-gate": { length: 6.4, line: 2.94 },
  "zero-two": { length: 8.6, line: 2.95 },
};

/** What is read on screen when the person has not added lines of their own. */
export const SCENE_LINES: Record<EasterEgg, SceneLine[]> = {
  frieren: [
    { title: "A spell that makes a field of flowers", note: "Added to your grimoire" },
    { title: "Himmel would have done the same", note: "So she does it too" },
    { title: "It was only ten years", note: "Not even a hundredth of her life" },
  ],
  "steins-gate": [
    { title: "El Psy Kongroo", note: "World line reached" },
    { title: "Christinaaa!", note: "There is no -tina" },
    { title: "I am a mad scientist!", note: "It's so cool!" },
  ],
  "zero-two": [
    { title: "Found you, darling" },
    { title: "Boku no darling", note: "Will you be my darling?" },
    { title: "The taste of a liar", note: "She likes it" },
  ],
};
