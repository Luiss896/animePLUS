import { ipcMain } from "electron";

import type { EasterEgg } from "@/shared/easter-eggs";

import {
  EASTER_EGG_LIST_SOUNDS_CHANNEL,
  EASTER_EGG_OPEN_FOLDER_CHANNEL,
  EASTER_EGG_READ_SOUND_CHANNEL,
} from "./easter-eggs-channels";
import { listSounds, openSoundsFolder, readSound } from "./easter-egg-sounds";

export function addEasterEggsListeners() {
  ipcMain.handle(EASTER_EGG_LIST_SOUNDS_CHANNEL, (_event, egg: EasterEgg) => listSounds(egg));
  ipcMain.handle(EASTER_EGG_READ_SOUND_CHANNEL, (_event, egg: EasterEgg, fileName: string) =>
    readSound(egg, fileName)
  );
  ipcMain.handle(EASTER_EGG_OPEN_FOLDER_CHANNEL, () => openSoundsFolder());
}
