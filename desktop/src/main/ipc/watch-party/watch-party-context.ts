import { contextBridge, ipcRenderer } from "electron";

import type { WatchPartyListener } from "@/shared/types";
import type { PartyMessage } from "@/shared/watch-party/protocol";

import type { PartyHostInfo } from "./lan-session";
import {
  WATCH_PARTY_FAILED_EVENT,
  WATCH_PARTY_GET_DISPLAY_NAME_CHANNEL,
  WATCH_PARTY_JOIN_CHANNEL,
  WATCH_PARTY_KEEP_AWAKE_CHANNEL,
  WATCH_PARTY_MESSAGE_EVENT,
  WATCH_PARTY_ONLINE_EVENT,
  WATCH_PARTY_SEND_CHANNEL,
  WATCH_PARTY_SET_DISPLAY_NAME_CHANNEL,
  WATCH_PARTY_START_HOST_CHANNEL,
  WATCH_PARTY_STOP_CHANNEL,
} from "./watch-party-channels";

/** Only one LAN session exists at a time, so one slot is enough. */
let listener: WatchPartyListener | null = null;

export function exposeWatchPartyContext() {
  ipcRenderer.on(WATCH_PARTY_MESSAGE_EVENT, (_event, message: PartyMessage, from: string) => {
    listener?.onMessage(message, from);
  });
  ipcRenderer.on(WATCH_PARTY_ONLINE_EVENT, (_event, online: boolean) => {
    listener?.onOnline(online);
  });
  ipcRenderer.on(WATCH_PARTY_FAILED_EVENT, (_event, reason: string) => {
    listener?.onFailed(reason);
  });

  contextBridge.exposeInMainWorld("watchParty", {
    /** LAN host: start listening. Returns the PIN and the addresses to share. */
    startHost: () => ipcRenderer.invoke(WATCH_PARTY_START_HOST_CHANNEL) as Promise<PartyHostInfo>,

    /** LAN guest: dial a host. Resolves once connected. */
    join: (address: string, pin: string, selfId: string) =>
      ipcRenderer.invoke(WATCH_PARTY_JOIN_CHANNEL, address, pin, selfId) as Promise<
        { ok: true } | { ok: false; error: string }
      >,
    send: (message: PartyMessage, to?: string) =>
      ipcRenderer.invoke(WATCH_PARTY_SEND_CHANNEL, message, to) as Promise<void>,
    stop: () => ipcRenderer.invoke(WATCH_PARTY_STOP_CHANNEL) as Promise<void>,
    setListener: (next: WatchPartyListener | null) => {
      listener = next;
    },

    /** Keeps timers running at full speed while the window is minimised or covered. */
    keepAwake: (enabled: boolean) =>
      ipcRenderer.invoke(WATCH_PARTY_KEEP_AWAKE_CHANNEL, enabled) as Promise<void>,

    getDisplayName: () =>
      ipcRenderer.invoke(WATCH_PARTY_GET_DISPLAY_NAME_CHANNEL) as Promise<string>,
    setDisplayName: (name: string) =>
      ipcRenderer.invoke(WATCH_PARTY_SET_DISPLAY_NAME_CHANNEL, name) as Promise<string>,
  });
}
