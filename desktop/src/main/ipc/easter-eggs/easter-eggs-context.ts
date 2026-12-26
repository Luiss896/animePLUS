import { contextBridge, ipcRenderer } from "electron";

import type { EasterEgg, EasterEggSounds } from "@/shared/easter-eggs";

import {
  EASTER_EGG_LIST_SOUNDS_CHANNEL,
  EASTER_EGG_OPEN_FOLDER_CHANNEL,
  EASTER_EGG_READ_SOUND_CHANNEL,
} from "./easter-eggs-channels";

export function exposeEasterEggsContext() {
  contextBridge.exposeInMainWorld("easterEggs", {
    listSounds: (egg: EasterEgg) =>
      ipcRenderer.invoke(EASTER_EGG_LIST_SOUNDS_CHANNEL, egg) as Promise<EasterEggSounds>,
    readSound: (egg: EasterEgg, fileName: string) =>
      ipcRenderer.invoke(EASTER_EGG_READ_SOUND_CHANNEL, egg, fileName) as Promise<Uint8Array>,
    openFolder: () => ipcRenderer.invoke(EASTER_EGG_OPEN_FOLDER_CHANNEL) as Promise<void>,
  });
}
