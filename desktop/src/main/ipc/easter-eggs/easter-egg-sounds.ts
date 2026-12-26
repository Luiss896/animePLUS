import { app, shell } from "electron";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { EASTER_EGGS, type EasterEgg, type EasterEggSounds } from "@/shared/easter-eggs";

const AUDIO_FILE = /\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/i;
const SONG_FILE = /^song\b/i;
const MAX_FILE_BYTES = 60 * 1024 * 1024;

const README = `Sounds of the hidden scenes of animePLUS
========================================

One folder for each scene: ${EASTER_EGGS.join(", ")}.

  song.mp3            plays for as long as the scene lasts
  song 1m29.mp3       the same, starting from 1:29
  any other name.mp3  a line. One is picked at random each time, all with the same
                      chance, and its file name is what you read on screen

Formats: mp3, m4a, aac, ogg, opus, wav, flac, webm.
The app ships with a set of sounds for every scene. If you put any sound in one
of these folders, that scene uses your files instead of the included set.
Without a song the app plays its own music. Without lines it only shows the text.
`;

function userSoundsFolder(): string {
  return path.join(app.getPath("userData"), "easter-eggs");
}

function soundsBesideSources(): string | null {
  const buildsFolder = path.dirname(path.dirname(app.getPath("exe")));
  if (path.basename(buildsFolder) !== "out") return null;
  const besideSources = path.join(path.dirname(buildsFolder), "easter-eggs");
  return existsSync(besideSources) ? besideSources : null;
}

async function hasAudio(folder: string): Promise<boolean> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries.some((entry) => entry.isFile() && AUDIO_FILE.test(entry.name));
}

/**
 * Sounds chosen by the person live in the user data folder and win over the included
 * set for that scene. A build run from its source folder (`desktop/out/<name>/`) reads
 * `desktop/easter-eggs` when there are none; an installed app reads the copy bundled
 * in its resources. An update never removes the user's files.
 */
async function folderOf(egg: EasterEgg): Promise<string> {
  if (!EASTER_EGGS.includes(egg)) throw new Error("Unknown easter egg.");
  const user = path.join(userSoundsFolder(), egg);
  if (await hasAudio(user)) return user;
  const besideSources = soundsBesideSources();
  if (besideSources) return path.join(besideSources, egg);
  return path.join(process.resourcesPath, "easter-eggs", egg);
}

export async function listSounds(egg: EasterEgg): Promise<EasterEggSounds> {
  const entries = await readdir(await folderOf(egg), { withFileTypes: true }).catch(() => []);
  const files = entries
    .filter((entry) => entry.isFile() && AUDIO_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  return {
    song: files.find((name) => SONG_FILE.test(name)) ?? null,
    lines: files.filter((name) => !SONG_FILE.test(name)),
  };
}

export async function readSound(egg: EasterEgg, fileName: string): Promise<Uint8Array> {
  const { song, lines } = await listSounds(egg);
  // Only names that come from the folder itself, so nothing outside it can be read.
  if (fileName !== song && !lines.includes(fileName)) throw new Error("Unknown sound.");
  const file = path.join(await folderOf(egg), fileName);
  if ((await stat(file)).size > MAX_FILE_BYTES) throw new Error("The sound file is too large.");
  return readFile(file);
}

export async function openSoundsFolder(): Promise<void> {
  const folder = userSoundsFolder();
  await Promise.all(EASTER_EGGS.map((egg) => mkdir(path.join(folder, egg), { recursive: true })));
  await writeFile(path.join(folder, "README.txt"), README);
  const error = await shell.openPath(folder);
  if (error) throw new Error(error);
}
