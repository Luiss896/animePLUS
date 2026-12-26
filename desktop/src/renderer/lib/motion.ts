import { useSyncExternalStore } from "react";

const MOTION_KEY = "motion";
const MOTION_EVENT = "animeplus:motion";
const systemQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

export const MOTION_CHOICES = [
  { value: "on", label: "On" },
  { value: "system", label: "System" },
  { value: "off", label: "Off" },
] as const;

export type MotionChoice = (typeof MOTION_CHOICES)[number]["value"];

/**
 * On unless the person says otherwise in the settings. Windows reports "reduce" for
 * everyone who turned its window effects off, often only to make the desktop faster,
 * and that alone must not leave the app without any motion.
 */
export function getMotionChoice(): MotionChoice {
  const stored = localStorage.getItem(MOTION_KEY);
  return MOTION_CHOICES.find((choice) => choice.value === stored)?.value ?? "on";
}

export function setMotionChoice(choice: MotionChoice): void {
  localStorage.setItem(MOTION_KEY, choice);
  applyMotion();
}

function applyMotion(): void {
  const choice = getMotionChoice();
  const reduced = choice === "off" || (choice === "system" && systemQuery.matches);
  document.documentElement.dataset.motion = reduced ? "reduced" : "full";
  window.dispatchEvent(new Event(MOTION_EVENT));
}

/** Before the first render: the stylesheet reads `data-motion` too. */
export function applyStoredMotion(): void {
  applyMotion();
  systemQuery.addEventListener("change", applyMotion);
}

/** Read at the moment of use: it can change. */
export function prefersReducedMotion(): boolean {
  return document.documentElement.dataset.motion === "reduced";
}

function onMotionChange(listener: () => void): () => void {
  window.addEventListener(MOTION_EVENT, listener);
  return () => window.removeEventListener(MOTION_EVENT, listener);
}

/** For what keeps running, and has to stop or start when the setting changes. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(onMotionChange, prefersReducedMotion);
}

/** Pseudo-random number between 0 and 1 that is always the same for the same seed. */
export function seededRandom(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/** Matches the size of a canvas to its box and the screen density; drawing stays in CSS pixels. */
export function fitCanvas(canvas: HTMLCanvasElement): { width: number; height: number } {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  canvas.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width, height };
}
