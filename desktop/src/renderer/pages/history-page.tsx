import { MoreHorizontal } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { HoverOverlay } from "@/renderer/components/koma/hover-overlay";
import { ProgressLine } from "@/renderer/components/koma/progress-line";
import { PAGE_CLASS, PageHeader } from "@/renderer/components/page-header";
import { Button } from "@/renderer/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/renderer/components/ui/dropdown-menu";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { useResumeHistoryEntry } from "@/renderer/hooks/use-resume-history-entry";
import { formatDurationMs } from "@/renderer/lib/format-duration";
import { cn } from "@/renderer/lib/utils";
import type { HistoryEntry } from "@/shared/types";

const HISTORY_SKELETON_ROWS = 8;

const COMPLETED_FRACTION = 0.95;

function progressLabel(entry: HistoryEntry): string {
  const total = entry.totalDurationMs;
  const cur = entry.currentDurationMs;
  if (total > 0) {
    if (isWatchCompleted(entry)) return `Finished, ${formatDurationMs(total)}`;
    return `${formatDurationMs(cur)} of ${formatDurationMs(total)}`;
  }
  if (cur > 0) {
    return formatDurationMs(cur);
  }
  return "Not started";
}

function isWatchCompleted(entry: HistoryEntry): boolean {
  const total = entry.totalDurationMs;
  return total > 0 && entry.currentDurationMs >= total * COMPLETED_FRACTION;
}

/** Local Monday 00:00 for the calendar week containing `nowMs`. */
function getLocalWeekStartMs(nowMs: number): number {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  const daysSinceMonday = (day + 6) % 7;
  d.setDate(d.getDate() - daysSinceMonday);
  return d.getTime();
}

interface HistoryStats {
  episodeCount: number;
  timeThisWeekMs: number;
  totalTimeMs: number;
}

function computeHistoryStats(entries: HistoryEntry[]): HistoryStats {
  const weekStart = getLocalWeekStartMs(Date.now());
  let timeThisWeekMs = 0;
  let totalTimeMs = 0;
  for (const e of entries) {
    const cur = Number.isFinite(e.currentDurationMs) ? Math.max(0, e.currentDurationMs) : 0;
    totalTimeMs += cur;
    if (e.timestamp >= weekStart) {
      timeThisWeekMs += cur;
    }
  }
  return {
    episodeCount: entries.length,
    timeThisWeekMs,
    totalTimeMs,
  };
}

/** Compact duration for the statistics (e.g. `3h 12m`, `45m`, `<1m`). */
function formatStatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0m";
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 1) return "<1m";
  const d = Math.floor(totalMin / (60 * 24));
  const h = Math.floor((totalMin % (60 * 24)) / 60);
  const m = totalMin % 60;
  if (d > 0) {
    return h > 0 ? `${d}d ${h}h` : `${d}d`;
  }
  if (h > 0) {
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${m}m`;
}

function animeTitle(entry: HistoryEntry): string {
  const t = entry.episode.title;
  return t.english ?? t.romanji ?? t.native ?? entry.episode.id;
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-display text-[34px] leading-[1.15] tabular-nums">{value}</span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading watch history">
      {Array.from({ length: HISTORY_SKELETON_ROWS }, (_, i) => (
        <Skeleton key={i} className="h-[74px] w-full" />
      ))}
    </div>
  );
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

type HistoryDay = { key: number; label: string; entries: HistoryEntry[] };

/** Split entries, already sorted newest first, by the local day they were watched. */
function groupByDay(entries: HistoryEntry[]): HistoryDay[] {
  const today = new Date().setHours(0, 0, 0, 0);
  const days: HistoryDay[] = [];
  for (const entry of entries) {
    const day = new Date(entry.timestamp).setHours(0, 0, 0, 0);
    const current = days[days.length - 1];
    if (current?.key === day) {
      current.entries.push(entry);
      continue;
    }
    // Rounded, because a day that changes the clocks is not 24 hours long.
    const daysAgo = Math.round((today - day) / 86_400_000);
    days.push({
      key: day,
      label:
        daysAgo === 0
          ? "Today"
          : daysAgo === 1
            ? "Yesterday"
            : new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(day),
      entries: [entry],
    });
  }
  return days;
}

export function HistoryPage() {
  const navigate = useNavigate();
  const { resumeHistoryEntry, disabledProviderDialog } = useResumeHistoryEntry();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    void window.recentlyWatched
      .read()
      .then((list) => {
        const sorted = [...list].sort((a, b) => b.timestamp - a.timestamp);
        setEntries(sorted);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const goToShow = useCallback(
    async (entry: HistoryEntry) => {
      try {
        await window.streamProvider.setActiveProvider(entry.provider);
      } catch {
        // best-effort; show route also carries providerId
      }
      navigate(
        `/show/${encodeURIComponent(entry.episode.id)}?providerId=${encodeURIComponent(entry.episode.providerId)}`
      );
    },
    [navigate]
  );

  const removeEntry = useCallback(async (id: string) => {
    setRemovingId(id);
    try {
      await window.recentlyWatched.remove(id);
      setEntries((prev) => prev.filter((e) => e.id !== id));
    } finally {
      setRemovingId(null);
    }
  }, []);

  const empty = !loading && entries.length === 0;

  const stats = useMemo(() => computeHistoryStats(entries), [entries]);
  const days = useMemo(() => groupByDay(entries), [entries]);

  return (
    <div className={cn(PAGE_CLASS, "gap-9")}>
      {disabledProviderDialog}
      <PageHeader
        title="History"
        description="Everything you have watched, most recent first."
        action={
          loading || empty ? null : (
            <div className="flex gap-12">
              <Stat value={stats.episodeCount} label="Episodes watched" />
              <Stat value={formatStatDurationMs(stats.timeThisWeekMs)} label="This week" />
              <Stat value={formatStatDurationMs(stats.totalTimeMs)} label="In total" />
            </div>
          )
        }
      />

      {loading ? (
        <HistorySkeleton />
      ) : empty ? (
        <p className="text-muted-foreground">No watch history yet.</p>
      ) : (
        days.map((day) => (
          <section key={day.key} className="flex flex-col gap-3">
            <h2 className="font-display text-2xl leading-tight">{day.label}</h2>
            <ul>
              {day.entries.map((entry) => {
                const busy = removingId === entry.id;
                const title = animeTitle(entry);
                return (
                  <li
                    key={entry.id}
                    data-play-scope
                    className="oa-row group flex items-center gap-5 border-t border-border py-3.5"
                  >
                    <button
                      type="button"
                      onClick={() => resumeHistoryEntry(entry)}
                      aria-label={`Resume ${title}, episode ${entry.episode.index}`}
                      className="grid min-w-0 flex-1 grid-cols-[132px_minmax(0,1fr)_220px_56px] items-center gap-6 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
                    >
                      <span
                        data-play-origin
                        className="oa-cut relative block h-[74px] w-[132px] bg-muted"
                      >
                        {entry.episode.thumbnail ? (
                          <img
                            src={entry.episode.thumbnail}
                            alt=""
                            className="oa-zoom h-full w-full object-cover"
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                          />
                        ) : null}
                        <HoverOverlay action="play" compact />
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <strong className="truncate text-base font-bold transition-colors duration-150 group-hover:text-accent-glow">
                          {title}
                        </strong>
                        <span className="text-sm text-muted-foreground">
                          Episode {entry.episode.index}
                        </span>
                      </span>
                      <span className="flex flex-col gap-2 text-sm tabular-nums text-muted-foreground">
                        {progressLabel(entry)}
                        <ProgressLine
                          value={
                            entry.totalDurationMs > 0
                              ? entry.currentDurationMs / entry.totalDurationMs
                              : 0
                          }
                        />
                      </span>
                      <span className="text-right text-sm tabular-nums text-muted-foreground">
                        {formatTime(entry.timestamp)}
                      </span>
                    </button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-muted-foreground"
                          disabled={busy}
                          aria-label={`Actions for ${animeTitle(entry)}`}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" sideOffset={4} className="min-w-[12rem]">
                        <DropdownMenuItem
                          onSelect={() => {
                            resumeHistoryEntry(entry);
                          }}
                        >
                          Go to episode
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => {
                            void goToShow(entry);
                          }}
                        >
                          Go to show
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive focus:bg-destructive/10"
                          disabled={busy}
                          onSelect={() => {
                            void removeEntry(entry.id);
                          }}
                        >
                          Remove from history
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
