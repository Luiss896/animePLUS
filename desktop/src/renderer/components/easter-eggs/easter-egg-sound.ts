import type { EasterEgg, EasterEggSounds } from "@/shared/easter-eggs";

import { SCENE_LINES, SCENE_TIMES, type SceneLine } from "./scenes";
import { SCENE_MUSIC } from "./scene-music";

const VOLUME_KEY = "easter-egg-volume";
const DEFAULT_VOLUME = 60;

const SONG_FADE_IN = 0.08;
const SONG_FADE_OUT = 1.1;
/** How much of the music is left under a line. */
const SONG_UNDER_LINE = 0.35;
/** Brings the music of the app near the loudness of a mastered song. */
const OWN_MUSIC_LEVEL = 2.1;
const QUICK_STOP = 0.18;
/** A scene waits for its line to be over, up to this many seconds of it. */
const LONGEST_LINE = 15;
const AFTER_LINE = 0.9;

/** From 0 (silent) to 100. */
export function getSecretVolume(): number {
  const stored = localStorage.getItem(VOLUME_KEY);
  const volume = stored === null ? NaN : Number(stored);
  return volume >= 0 && volume <= 100 ? volume : DEFAULT_VOLUME;
}

export function setSecretVolume(volume: number): void {
  localStorage.setItem(VOLUME_KEY, String(volume));
}

export interface PreparedScene {
  line: SceneLine;
  /** Seconds. */
  length: number;
  songFile: string | null;
  lineFile: string | null;
}

/** The lines of the person replace the ones of the app. */
export async function prepareScene(egg: EasterEgg): Promise<PreparedScene> {
  const times = SCENE_TIMES[egg];
  const sounds: EasterEggSounds = await window.easterEggs
    .listSounds(egg)
    .catch(() => ({ song: null, lines: [] }));

  if (sounds.lines.length === 0) {
    const title = drawLine(
      egg,
      SCENE_LINES[egg].map((line) => line.title)
    );
    const line = SCENE_LINES[egg].find((item) => item.title === title) ?? SCENE_LINES[egg][0];
    return { line, length: times.length, songFile: sounds.song, lineFile: null };
  }
  const lineFile = drawLine(egg, sounds.lines);
  const seconds = Math.min(LONGEST_LINE, await readDuration(egg, lineFile));
  return {
    line: { title: lineFile.replace(/\.[^.]+$/, "") },
    length: Math.max(times.length, times.line + seconds + AFTER_LINE),
    songFile: sounds.song,
    lineFile,
  };
}

const decks = new Map<EasterEgg, { left: string[]; last: string }>();

/**
 * Like cards from a deck: all have the same chance, and nothing comes back before the
 * others have been drawn. The deck is shuffled again when it is over.
 */
function drawLine(egg: EasterEgg, lines: string[]): string {
  const deck = decks.get(egg);
  let left = deck?.left.filter((line) => lines.includes(line)) ?? [];
  if (left.length === 0) left = lines;
  // Right after a shuffle, the line that was just heard waits for its turn.
  const choices = left.length > 1 ? left.filter((line) => line !== deck?.last) : left;
  const drawn = choices[Math.floor(Math.random() * choices.length)];
  decks.set(egg, { left: left.filter((line) => line !== drawn), last: drawn });
  return drawn;
}

/** Seconds of a sound, 0 when it cannot be read. */
async function readDuration(egg: EasterEgg, fileName: string): Promise<number> {
  let url: string | null = null;
  try {
    url = URL.createObjectURL(new Blob([await window.easterEggs.readSound(egg, fileName)]));
    const audio = new Audio();
    const seconds = new Promise<number>((resolve, reject) => {
      audio.onloadedmetadata = () => resolve(audio.duration);
      audio.onerror = () => reject(audio.error);
    });
    audio.src = url;
    const duration = await seconds;
    return Number.isFinite(duration) ? duration : 0;
  } catch {
    return 0;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/** `song 1m29.mp3` starts from 1:29. */
export function songStart(fileName: string): number {
  const time = /(\d+)m(\d{1,2})/i.exec(fileName);
  return time ? Number(time[1]) * 60 + Number(time[2]) : 0;
}

/** Plays the music and the line of a scene. The function it returns cuts them short. */
export function playSceneSound(egg: EasterEgg, scene: PreparedScene): () => void {
  const volume = getSecretVolume() / 100;
  if (volume === 0) return () => undefined;

  const { length } = scene;
  const lineAt = SCENE_TIMES[egg].line;
  const context = new AudioContext();
  const urls: string[] = [];
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  let closed = false;

  const master = context.createGain();
  // The ear hears loudness in steps: a squared slider feels even.
  master.gain.value = volume ** 2 * 1.6;
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.ratio.value = 12;
  master.connect(limiter).connect(context.destination);

  const start = context.currentTime + 0.03;
  const end = start + length;
  const music = context.createGain();
  music.gain.setValueAtTime(0, start);
  music.gain.linearRampToValueAtTime(1, start + SONG_FADE_IN);
  music.gain.setValueAtTime(1, end - SONG_FADE_OUT);
  music.gain.linearRampToValueAtTime(0, end);
  const ducking = context.createGain();
  music.connect(ducking).connect(master);

  const close = () => {
    if (closed) return;
    closed = true;
    timers.forEach(clearTimeout);
    urls.forEach((url) => URL.revokeObjectURL(url));
    void context.close();
  };

  const load = async (fileName: string, output: AudioNode, from = 0) => {
    const bytes = await window.easterEggs.readSound(egg, fileName);
    const url = URL.createObjectURL(new Blob([bytes]));
    urls.push(url);
    const element = new Audio(url);
    element.preload = "auto";
    if (from > 0) element.currentTime = from;
    if (!closed) context.createMediaElementSource(element).connect(output);
    return element;
  };
  const after = (seconds: number, run: () => void) => {
    const wait = Math.max(0, start + seconds - context.currentTime);
    timers.push(setTimeout(() => !closed && run(), wait * 1000));
  };

  if (scene.songFile) {
    load(scene.songFile, music, songStart(scene.songFile))
      .then((song) => (closed ? undefined : song.play()))
      .catch((error: unknown) => {
        console.warn("[easter-egg] this song cannot be played", scene.songFile, error);
      });
  } else {
    const level = context.createGain();
    level.gain.value = OWN_MUSIC_LEVEL;
    level.connect(music);
    SCENE_MUSIC[egg](context, level, start);
  }

  let lineEndsAt = 0;
  if (scene.lineFile) {
    load(scene.lineFile, master)
      .then((voice) => {
        after(lineAt, () => {
          const now = context.currentTime;
          const seconds = Math.min(LONGEST_LINE, voice.duration || LONGEST_LINE);
          lineEndsAt = now + seconds;
          ducking.gain.setTargetAtTime(SONG_UNDER_LINE, now, 0.06);
          ducking.gain.setTargetAtTime(1, lineEndsAt, 0.2);
          void voice.play();
        });
      })
      .catch((error: unknown) => {
        console.warn("[easter-egg] this line cannot be played", scene.lineFile, error);
      });
  }

  // Closed after the scene, once the line that is being said has finished.
  after(length + 0.2, () => {
    const left = Math.max(0, lineEndsAt - context.currentTime);
    timers.push(setTimeout(close, left * 1000));
  });

  return () => {
    if (closed) return;
    master.gain.setTargetAtTime(0, context.currentTime, QUICK_STOP / 4);
    timers.push(setTimeout(close, QUICK_STOP * 1000));
  };
}
