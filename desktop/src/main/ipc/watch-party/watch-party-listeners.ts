import { BrowserWindow, ipcMain } from "electron";

import {
  joinParty,
  sendPartyMessage,
  setPartySink,
  startPartyHost,
  stopParty,
} from "./lan-session";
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
import { getPartyDisplayName, setPartyDisplayName } from "./watch-party-store";

function broadcast(channel: string, ...payload: unknown[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...payload);
  }
}

export function addWatchPartyListeners(): void {
  setPartySink({
    onMessage: (message, from) => broadcast(WATCH_PARTY_MESSAGE_EVENT, message, from),
    onOnline: (online) => broadcast(WATCH_PARTY_ONLINE_EVENT, online),
    onFailed: (reason) => broadcast(WATCH_PARTY_FAILED_EVENT, reason),
  });

  ipcMain.handle(WATCH_PARTY_START_HOST_CHANNEL, () => startPartyHost());
  ipcMain.handle(
    WATCH_PARTY_JOIN_CHANNEL,
    async (_event, address: string, pin: string, selfId: string) => {
      try {
        await joinParty(address, pin, selfId);
        return { ok: true };
      } catch (error: unknown) {
        return { ok: false, error: error instanceof Error ? error.message : "Connection failed" };
      }
    }
  );
  ipcMain.handle(WATCH_PARTY_SEND_CHANNEL, (_event, message: unknown, to?: string) => {
    sendPartyMessage(message, to);
  });
  ipcMain.handle(WATCH_PARTY_STOP_CHANNEL, () => stopParty());

  ipcMain.handle(WATCH_PARTY_KEEP_AWAKE_CHANNEL, (event, enabled: boolean) => {
    event.sender.setBackgroundThrottling(!enabled);
  });

  ipcMain.handle(WATCH_PARTY_GET_DISPLAY_NAME_CHANNEL, () => getPartyDisplayName());
  ipcMain.handle(WATCH_PARTY_SET_DISPLAY_NAME_CHANNEL, (_event, name: string) =>
    setPartyDisplayName(name)
  );
}

/** Release the listening socket when the app quits. */
export function stopWatchPartyOnQuit(): void {
  void stopParty();
}
