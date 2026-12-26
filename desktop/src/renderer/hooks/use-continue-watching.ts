import { useCallback, useEffect, useMemo, useState } from "react";

import { isCompleted } from "@/renderer/hooks/use-watched-episodes";
import {
  historyShowKey,
  latestEntryPerShow,
  nextEpisodeEntry,
} from "@/renderer/lib/continue-watching";
import { forEachWithConcurrency } from "@/renderer/lib/for-each-with-concurrency";
import type { HistoryEntry } from "@/shared/types";

const MAX_SHOWS = 12;
/** Finished shows drop out of the row, so a few more than fit are looked up. */
const MAX_LOOKUPS = 20;
const LOOKUP_CONCURRENCY = 3;
/** After this the page opens anyway; slower answers join the row when they arrive. */
const LOOKUP_PATIENCE_MS = 4000;

const EPISODES_KEY = "continue-watching-episodes";
const REMOVED_KEY = "continue-watching-removed";

/** Episode numbers of a show, or null when its source did not answer. */
type EpisodeLists = Record<string, string[] | null>;

function readStored<T extends object>(key: string): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return (value && typeof value === "object" ? value : {}) as T;
  } catch {
    return {} as T;
  }
}

function store(key: string, value: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Only a cache and a preference: the page works without them.
  }
}

/** The same show can have different episodes on another source, or dubbed. */
function episodeListKey({ provider, episode }: HistoryEntry): string {
  return `${provider}:${episode.providerId}:${episode.mode}`;
}

/**
 * The shows to continue, one entry each: the episode left halfway, or the next one when
 * the last was finished. A show with nothing left to watch is not listed, and comes
 * back by itself when a new episode is out.
 */
export function useContinueWatching() {
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [episodeLists, setEpisodeLists] = useState<EpisodeLists>(() =>
    readStored<EpisodeLists>(EPISODES_KEY)
  );
  const [removedAt, setRemovedAt] = useState<Record<string, number>>(() =>
    readStored<Record<string, number>>(REMOVED_KEY)
  );
  const [isPatient, setIsPatient] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => setIsPatient(false), LOOKUP_PATIENCE_MS);
    void (async () => {
      const entries = await window.recentlyWatched.read().catch((): HistoryEntry[] => []);
      if (cancelled) return;
      setHistory(entries);

      const finished = latestEntryPerShow(entries).slice(0, MAX_LOOKUPS).filter(isCompleted);
      // Starts from the lists of last time, without the shows no longer needed.
      const known = readStored<EpisodeLists>(EPISODES_KEY);
      const fresh: EpisodeLists = {};
      for (const entry of finished) {
        const key = episodeListKey(entry);
        if (known[key]) fresh[key] = known[key];
      }
      await forEachWithConcurrency(finished, LOOKUP_CONCURRENCY, async (entry) => {
        if (cancelled) return;
        const key = episodeListKey(entry);
        const { providerId, mode } = entry.episode;
        const answer = await window.streamProvider
          .getEpisodes(providerId, mode, entry.provider)
          .catch((): string[] => []);
        // An empty list for a show that was watched means the source has a problem.
        const list = answer.length > 0 ? answer : (fresh[key] ?? null);
        fresh[key] = list;
        if (!cancelled) setEpisodeLists((current) => ({ ...current, [key]: list }));
      });
      if (!cancelled) store(EPISODES_KEY, fresh);
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  const { entries, isWaiting } = useMemo(() => {
    const shown: HistoryEntry[] = [];
    let waiting = false;
    for (const latest of latestEntryPerShow(history ?? []).slice(0, MAX_LOOKUPS)) {
      if (latest.timestamp <= (removedAt[historyShowKey(latest)] ?? 0)) continue;
      if (!isCompleted(latest)) {
        shown.push(latest);
        continue;
      }
      const list = episodeLists[episodeListKey(latest)];
      if (list === undefined) waiting = true;
      else if (list === null) shown.push(latest);
      else {
        const next = nextEpisodeEntry(latest, list, history ?? []);
        if (next) shown.push(next);
      }
    }
    return { entries: shown.slice(0, MAX_SHOWS), isWaiting: waiting };
  }, [episodeLists, history, removedAt]);

  /**
   * Hides a show until it is watched again. Deleting its last history entry instead
   * would only bring the same episode back, as the one after the entry before.
   */
  const remove = useCallback((entry: HistoryEntry) => {
    setRemovedAt((current) => {
      const next = { ...current, [historyShowKey(entry)]: Date.now() };
      store(REMOVED_KEY, next);
      return next;
    });
  }, []);

  return { entries, loading: history === null || (isWaiting && isPatient), remove };
}
