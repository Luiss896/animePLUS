import { Check, X } from "lucide-react";
import React, { type CSSProperties } from "react";

import { HoverOverlay } from "@/renderer/components/koma/hover-overlay";
import { ProgressLine } from "@/renderer/components/koma/progress-line";
import { formatDurationMs } from "@/renderer/lib/format-duration";
import { cn } from "@/renderer/lib/utils";

export type EpisodeCardProps = {
  thumbnailUrl?: string | null;
  episodeIndex: number;
  /** Text under the picture: the episode title, or the show name on the home page. */
  title?: string | null;
  /**
   * When set, the title becomes a link of its own (to the series page) while the
   * picture keeps the card's action (resume).
   */
  onTitleClick?: () => void;
  /** Accessible label for the title link; required for a useful announcement. */
  titleLinkLabel?: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  /** `carousel`: fixed width and `data-carousel-item` for horizontal scroll rows. */
  layout?: "grid" | "carousel";
  totalDurationMs?: number;
  currentDurationMs?: number;
  /** When set, reveals a control on hover/focus that drops the show from the row. */
  onRemove?: () => void;
  /** Accessible label for the remove control; defaults to a generic Remove. */
  removeLabel?: string;
  /** Tags the episode as seen and prints its picture in grey. */
  watched?: boolean;
};

export function EpisodeCard({
  thumbnailUrl,
  episodeIndex,
  title,
  onTitleClick,
  titleLinkLabel,
  onClick,
  disabled,
  className,
  style,
  layout = "grid",
  totalDurationMs,
  currentDurationMs,
  onRemove,
  removeLabel = "Remove",
  watched = false,
}: EpisodeCardProps) {
  const hasProgress = totalDurationMs != null && totalDurationMs > 0 && currentDurationMs != null;
  const titleClass =
    "line-clamp-2 min-w-0 text-left text-base font-bold leading-snug transition-colors duration-150";

  return (
    <div
      className={cn(
        "group relative min-w-0",
        layout === "carousel" && "w-[280px] flex-shrink-0",
        disabled && "opacity-60",
        className
      )}
      style={style}
      data-play-scope
      {...(watched ? { "data-watched-episode": "true" } : {})}
      {...(layout === "carousel" ? { "data-carousel-item": true } : {})}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={`Episode ${episodeIndex}${title ? `, ${title}` : ""}${watched ? ", watched" : ""}`}
        className="oa-thumb peer relative block aspect-video w-full overflow-hidden bg-muted outline-none"
        data-play-origin
      >
        {thumbnailUrl ? (
          <img
            src={thumbnailUrl}
            alt=""
            draggable={false}
            loading="lazy"
            decoding="async"
            className={cn("oa-zoom h-full w-full object-cover", watched && "oa-seen")}
          />
        ) : null}
        <HoverOverlay action="play" />
        {/*
          Number and state sit on the picture, always in the same corner: they are
          what you look for when scanning the list, and the title is not.
        */}
        <span className="absolute bottom-0 left-0 flex h-9 items-stretch">
          <span className="oa-tab relative z-[1] flex items-baseline gap-1.5 bg-background pl-0.5 pr-5 pt-1.5">
            <span className="text-[13px] text-muted-foreground">Ep.</span>
            <span className="font-display text-[26px] leading-none tabular-nums">
              {episodeIndex}
            </span>
          </span>
          {watched ? (
            <span
              className="oa-tag -ml-1.5 flex items-center gap-1.5 bg-accent-solid pl-4 pr-5 text-[13px] font-bold text-white"
              data-episode-watched="true"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
              Watched
            </span>
          ) : null}
        </span>
      </button>

      {onRemove ? (
        <button
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded bg-background text-foreground opacity-0 outline-none transition-opacity hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}

      <div className="flex pr-5 pt-2.5 peer-focus-visible:underline peer-focus-visible:underline-offset-4">
        {title ? (
          onTitleClick ? (
            <button
              type="button"
              aria-label={titleLinkLabel ?? title}
              title={titleLinkLabel ?? title}
              data-episode-subtitle-link="true"
              onClick={onTitleClick}
              className={cn(
                titleClass,
                "underline-offset-4 outline-none hover:underline focus-visible:underline"
              )}
            >
              {title}
            </button>
          ) : (
            <span className={cn(titleClass, watched && "text-muted-foreground")}>{title}</span>
          )
        ) : null}
      </div>

      {hasProgress ? (
        <div className="flex items-center gap-3 pr-7 pt-1.5 text-[13px] tabular-nums text-muted-foreground">
          <ProgressLine value={currentDurationMs / totalDurationMs} />
          <span className="shrink-0">
            {formatDurationMs(currentDurationMs)} of {formatDurationMs(totalDurationMs)}
          </span>
        </div>
      ) : null}
    </div>
  );
}
