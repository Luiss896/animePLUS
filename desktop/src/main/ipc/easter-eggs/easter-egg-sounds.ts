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
Without a song the app plays its own music. Without lines it only shows the text.
These files stay on this computer.
`;

/**
 * A build that is run from its source folder (`desktop/out/<name>/`) reads the sounds
 * from `desktop/easter-eggs`, which git ignores. An installed app reads them from the
 * data of the user, which an update never removes.
 */
function soundsFolder(): string {
  const buildsFolder = path.dirname(path.dirname(app.getPath("exe")));
  const besideSources = path.join(path.dirname(buildsFolder), "easter-eggs");
  if (path.basename(buildsFolder) === "out" && existsSync(besideSources)) return besideSources;
  return path.join(app.getPath("userData"), "easter-eggs");
}

function folderOf(egg: EasterEgg): string {
  if (!EASTER_EGGS.includes(egg)) throw new Error("Unknown easter egg.");
  return path.join(soundsFolder(), egg);
}

export async function listSounds(egg: EasterEgg): Promise<EasterEggSounds> {
  const entries = await readdir(folderOf(egg), { withFileTypes: true }).catch(() => []);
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
  const file = path.join(folderOf(egg), fileName);
  if ((await stat(file)).size > MAX_FILE_BYTES) throw new Error("The sound file is too large.");
  return readFile(file);
}

export async function openSoundsFolder(): Promise<void> {
  await Promise.all(EASTER_EGGS.map((egg) => mkdir(folderOf(egg), { recursive: true })));
  await writeFile(path.join(soundsFolder(), "README.txt"), README);
  const error = await shell.openPath(soundsFolder());
  if (error) throw new Error(error);
}
