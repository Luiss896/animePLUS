import { app, ipcMain } from "electron";
import fs from "fs";
import path from "path";

import { isIncognitoEnabled } from "@/main/ipc/privacy/privacy-store";
import type { HistoryEntry } from "@/shared/types";

import {
  RECENTLY_WATCHED_CLEAR_CHANNEL,
  RECENTLY_WATCHED_READ_CHANNEL,
  RECENTLY_WATCHED_REMOVE_CHANNEL,
  RECENTLY_WATCHED_UPSERT_CHANNEL,
  RECENTLY_WATCHED_UPSERT_SYNC_CHANNEL,
} from "./recently-watched-channels";

const FILENAME = "watch-history.json";

function getFilePath(): string {
  return path.join(app.getPath("userData"), FILENAME);
}

function isValidHistoryEntry(x: unknown): x is HistoryEntry {
  if (!x || typeof x !== "object") return false;
  const e = x as Record<string, unknown>;
  if (typeof e.id !== "string") return false;
  if (typeof e.provider !== "string") return false;
  if (typeof e.currentDurationMs !== "number" || !Number.isFinite(e.currentDurationMs))
    return false;
  if (typeof e.totalDurationMs !== "number" || !Number.isFinite(e.totalDurationMs)) return false;
  if (typeof e.timestamp !== "number" || !Number.isFinite(e.timestamp)) return false;
  const ep = e.episode;
  if (!ep || typeof ep !== "object") return false;
  const epObj = ep as Record<string, unknown>;
  if (epObj.id != null && typeof epObj.id !== "string") return false;
  if (typeof epObj.providerId !== "string") return false;
  if (typeof epObj.index !== "number" || !Number.isFinite(epObj.index)) return false;
  if (epObj.mode !== "sub" && epObj.mode !== "dub") return false;
  if (epObj.thumbnail !== null && typeof epObj.thumbnail !== "string") return false;
  const title = epObj.title;
  if (!title || typeof title !== "object") return false;
  return true;
}

/**
 * Everything here is synchronous on purpose. Each change reads the whole file and
 * writes it back; with asynchronous calls two of them could overlap, and the later
 * write dropped what the earlier one had added. The file is small and changes a few
 * times per episode.
 */
function readEntries(filePath: string): HistoryEntry[] {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf-8");
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    // Locked or unreadable is not the same as empty: the caller must not write over it.
    throw error;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter(isValidHistoryEntry);
  } catch {
    // Damaged: handled below.
  }
  fs.copyFileSync(filePath, `${filePath}.damaged`);
  return [];
}

/** Written aside and then swapped in, so a crash cannot leave half a file. */
function writeEntries(filePath: string, entries: HistoryEntry[]): void {
  const temporaryPath = `${filePath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(entries), "utf-8");
  fs.renameSync(temporaryPath, filePath);
}

function upsertEntry(entry: unknown): void {
  if (isIncognitoEnabled() || !isValidHistoryEntry(entry)) return;
  try {
    const filePath = getFilePath();
    const others = readEntries(filePath).filter((e) => e.id !== entry.id);
    writeEntries(filePath, [...others, entry]);
  } catch {
    // Ignore write errors (e.g. disk full)
  }
}

export function addRecentlyWatchedListeners() {
  ipcMain.handle(RECENTLY_WATCHED_UPSERT_CHANNEL, (_event, entry: unknown): void => {
    upsertEntry(entry);
  });
  ipcMain.on(RECENTLY_WATCHED_UPSERT_SYNC_CHANNEL, (event, entry: unknown): void => {
    upsertEntry(entry);
    event.returnValue = undefined;
  });

  ipcMain.handle(RECENTLY_WATCHED_READ_CHANNEL, (): HistoryEntry[] => {
    try {
      return readEntries(getFilePath());
    } catch {
      return [];
    }
  });

  ipcMain.handle(RECENTLY_WATCHED_CLEAR_CHANNEL, (): void => {
    try {
      writeEntries(getFilePath(), []);
    } catch {
      // Ignore write errors
    }
  });

  ipcMain.handle(RECENTLY_WATCHED_REMOVE_CHANNEL, (_event, id: unknown): void => {
    if (typeof id !== "string" || id.length === 0) return;
    try {
      const filePath = getFilePath();
      const existing = readEntries(filePath);
      const next = existing.filter((e) => e.id !== id);
      if (next.length !== existing.length) writeEntries(filePath, next);
    } catch {
      // Ignore write errors
    }
  });
}
