import { Play, X } from "lucide-react";
import React, { useEffect, useState } from "react";

import { HalftoneImage } from "@/renderer/components/koma/halftone-image";
import { HoverOverlay } from "@/renderer/components/koma/hover-overlay";
import { ProgressLine } from "@/renderer/components/koma/progress-line";
import { Button } from "@/renderer/components/ui/button";
import { formatDurationMs } from "@/renderer/lib/format-duration";
import { cn } from "@/renderer/lib/utils";
import type { HistoryEntry } from "@/shared/types";

/**
 * Name of the show behind a history entry.
 *
 * `showName` is preferred because `title` held the show name only in entries
 * written before the two were stored separately.
 */
export function historyEntryLabel(entry: HistoryEntry): string {
  return (
    entry.episode.showName ??
    entry.episode.title.english ??
    entry.episode.title.romanji ??
    entry.episode.title.native ??
    entry.episode.id
  );
}

function entryProgress(entry: HistoryEntry): number {
  return entry.totalDurationMs > 0 ? entry.currentDurationMs / entry.totalDurationMs : 0;
}

/** Position of a panel in the page, in percent, and its outline. */
type PanelShape = {
  left: number;
  top: number;
  width: number;
  height: number;
  outline: string;
  /** Corner of the caption; the first panel has none, its text is beside the page. */
  caption?: "left" | "right";
};

/** One layout per number of panels. The gutters keep the same lean in all of them. */
const PAGE_LAYOUTS: Record<1 | 2 | 3, PanelShape[]> = {
  1: [
    {
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      outline: "8% 0, 100% 0, 100% 100%, 0 100%",
    },
  ],
  2: [
    {
      left: 0,
      top: 0,
      width: 64,
      height: 100,
      outline: "12.5% 0, 100% 0, 87.5% 100%, 0 100%",
    },
    {
      left: 57.2,
      top: 0,
      width: 42.8,
      height: 100,
      outline: "18.69% 0, 100% 0, 100% 100%, 0 100%",
      caption: "right",
    },
  ],
  3: [
    {
      left: 0,
      top: 0,
      width: 64,
      height: 100,
      outline: "12.5% 0, 100% 0, 87.5% 100%, 0 100%",
    },
    {
      left: 61.16,
      top: 0,
      width: 38.84,
      height: 53,
      outline: "10.9% 0, 100% 0, 100% 84.9%, 0 100%",
      caption: "left",
    },
    {
      left: 57.4,
      top: 47.5,
      width: 42.6,
      height: 52.5,
      outline: "8.36% 15.2%, 100% 0, 100% 100%, 0 100%",
      caption: "right",
    },
  ],
};

interface ContinuePanelsProps {
  /** Most recent first; only the first three are drawn. */
  entries: HistoryEntry[];
  onResume: (entry: HistoryEntry) => void;
  onOpenShow: (entry: HistoryEntry) => void;
  onRemove: (entry: HistoryEntry) => void;
}

/** Time each panel spends in colour; the same as `oa-come-alive` in the stylesheet. */
const ALIVE_MS = 7000;

/**
 * Opening of the home page: what to watch next, drawn as a manga page. One panel
 * at a time takes its colours, then hands over to the next.
 */
export function ContinuePanels({ entries, onResume, onOpenShow, onRemove }: ContinuePanelsProps) {
  const shown = entries.slice(0, 3);
  const [aliveIndex, setAliveIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setAliveIndex((index) => index + 1), ALIVE_MS);
    return () => clearInterval(timer);
  }, []);

  if (shown.length === 0) return null;

  const [main] = shown;
  const mainLabel = historyEntryLabel(main);
  const layout = PAGE_LAYOUTS[shown.length as 1 | 2 | 3];

  return (
    <section
      data-play-scope
      aria-label="Continue watching"
      data-home-row="continue"
      className="oa-parallax grid h-[440px] grid-cols-[minmax(250px,330px)_minmax(0,1fr)] gap-[22px]"
    >
      <div className="flex flex-col justify-center gap-[18px]">
        <h1 className="oa-heading font-display text-[46px] leading-[1.12]">
          <button
            type="button"
            onClick={() => onOpenShow(main)}
            title={`Open the series page for ${mainLabel}`}
            className="line-clamp-4 rounded pb-1.5 text-left underline-offset-8 outline-none hover:underline hover:decoration-2 focus-visible:underline"
          >
            {mainLabel}
          </button>
        </h1>
        <div className="flex max-w-[260px] flex-col gap-2.5">
          <div className="flex justify-between gap-3 text-sm tabular-nums text-muted-foreground">
            <span>Episode {main.episode.index}</span>
            {main.totalDurationMs > 0 ? (
              <span>
                {formatDurationMs(main.currentDurationMs)} of{" "}
                {formatDurationMs(main.totalDurationMs)}
              </span>
            ) : null}
          </div>
          <ProgressLine value={entryProgress(main)} />
        </div>
        <div className="flex items-center gap-3 pl-1 pt-2">
          <Button type="button" size="lg" onClick={() => onResume(main)}>
            <Play className="!size-3.5 fill-current" aria-hidden="true" />
            {main.currentDurationMs > 0 ? "Resume" : "Play"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            onClick={() => onRemove(main)}
            aria-label={`Remove ${mainLabel} from Continue watching`}
            title="Remove from Continue watching"
          >
            <X />
          </Button>
        </div>
      </div>

      <div className="relative">
        {shown.map((entry, index) => {
          const shape = layout[index];
          const label = historyEntryLabel(entry);
          return (
            <div
              key={entry.id}
              data-play-scope
              data-play-origin
              // Not quite opaque so that Chromium clips the panel as one picture. Clipped
              // layer by layer, the paper shows as a hairline around the caption.
              data-alive={aliveIndex % shown.length === index || undefined}
              className="oa-panel group/koma absolute bg-paper opacity-[0.999]"
              style={
                {
                  "--oa-i": index,
                  left: `${shape.left}%`,
                  top: `${shape.top}%`,
                  width: `${shape.width}%`,
                  height: `${shape.height}%`,
                  clipPath: `polygon(${shape.outline})`,
                } as React.CSSProperties
              }
            >
              {entry.episode.thumbnail ? <HalftoneImage src={entry.episode.thumbnail} /> : null}
              <HoverOverlay action="play" plain />
              <button
                type="button"
                onClick={() => onResume(entry)}
                aria-label={`Resume ${label}, episode ${entry.episode.index}`}
                className="absolute inset-0 outline-none"
              />
              {shape.caption ? (
                <>
                  <div
                    className={cn(
                      "pointer-events-none absolute bottom-0 flex w-[200px] max-w-[62%] flex-col gap-0.5 bg-background px-4 pt-2.5",
                      // The left caption sits on the panel's leaning base.
                      shape.caption === "left" ? "left-0 pb-6" : "right-0 pb-3"
                    )}
                  >
                    <strong className="line-clamp-2 text-sm font-bold leading-tight">
                      {label}
                    </strong>
                    <span className="pb-1 text-[13px] tabular-nums text-muted-foreground">
                      Ep. {entry.episode.index}
                      {entry.currentDurationMs > 0
                        ? `, ${formatDurationMs(entry.currentDurationMs)}`
                        : null}
                    </span>
                    <ProgressLine value={entryProgress(entry)} />
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemove(entry)}
                    aria-label={`Remove ${label} from Continue watching`}
                    title="Remove from Continue watching"
                    className="absolute right-3 top-7 grid h-8 w-8 place-items-center rounded bg-background text-foreground opacity-0 outline-none transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover/koma:opacity-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
