import { isCompleted } from "@/renderer/hooks/use-watched-episodes";
import type { HistoryEntry } from "@/shared/types";

/** History keeps one entry per episode; this is what they have in common. */
export function historyShowKey(entry: HistoryEntry): string {
  return entry.episode.id || entry.episode.providerId;
}

/** The latest entry of every show, most recent first. */
export function latestEntryPerShow(history: HistoryEntry[]): HistoryEntry[] {
  const latest = new Map<string, HistoryEntry>();
  for (const entry of history) {
    const known = latest.get(historyShowKey(entry));
    if (!known || entry.timestamp >= known.timestamp) latest.set(historyShowKey(entry), entry);
  }
  return [...latest.values()].sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * What to play after a finished episode: the first later one not finished yet, or null
 * when the show has none (all seen, or the next one is not out).
 *
 * An episode that was already started keeps its position. One that was never opened
 * borrows the finished one's entry, with a clean progress.
 */
export function nextEpisodeEntry(
  finished: HistoryEntry,
  episodes: string[],
  history: HistoryEntry[]
): HistoryEntry | null {
  const sameShow = history.filter((entry) => historyShowKey(entry) === historyShowKey(finished));
  const later = episodes
    .map(Number)
    .filter((index) => Number.isFinite(index) && index > finished.episode.index)
    .sort((a, b) => a - b);

  for (const index of later) {
    const opened = sameShow.filter((entry) => entry.episode.index === index);
    if (opened.some(isCompleted)) continue;
    const [started] = opened.sort((a, b) => b.timestamp - a.timestamp);
    if (started) return started;
    return {
      ...finished,
      id: `${finished.provider}:${historyShowKey(finished)}-${index}`,
      episode: { ...finished.episode, index },
      currentDurationMs: 0,
      totalDurationMs: 0,
    };
  }
  return null;
}
