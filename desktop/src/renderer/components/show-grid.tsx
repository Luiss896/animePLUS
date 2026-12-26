import { Check, ImageOff } from "lucide-react";
import React, { useState } from "react";

import { HoverOverlay } from "@/renderer/components/koma/hover-overlay";
import { ProgressLine } from "@/renderer/components/koma/progress-line";
import { cn } from "@/renderer/lib/utils";

export type ShowCardItem = {
  id: string;
  rating?: number;
  coverUrl: string | null;
  /** Typically the show title. */
  title: string;
  /** Line under the title, e.g. "28 sub, 28 dub" or "Episode 4". */
  subtitle?: string;
  /** Share already watched, 0 to 1; draws the line under the cover. */
  progress?: number;
  /** Shows a check next to the subtitle. */
  watched?: boolean;
  /** What a click does, for the hover tile. Default `open`. */
  action?: "play" | "open";
  /** Called when the item is clicked (e.g. navigate to watch page). */
  onClick: () => void;
};

export const SHOW_GRID_CLASS =
  "grid grid-cols-2 gap-x-6 gap-y-9 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6";

/** Shape shared by covers and their loading placeholders. */
export const COVER_ASPECT_CLASS = "aspect-[3/4]";

export function ShowCard({
  item,
  layout = "carousel",
}: {
  item: ShowCardItem;
  layout?: "carousel" | "grid";
}) {
  const [failed, setFailed] = useState(false);

  const showFallback = failed || !item.coverUrl;

  return (
    <button
      type="button"
      className={cn(
        "group flex flex-col gap-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background",
        layout === "carousel" && "w-[180px] flex-shrink-0",
        layout === "grid" && "w-full min-w-0"
      )}
      {...(layout === "carousel" ? { "data-carousel-item": true } : {})}
      data-play-scope
      onClick={item.onClick}
      onDragStart={(event) => event.preventDefault()}
    >
      <span
        data-play-origin
        className={cn("relative block w-full overflow-hidden bg-muted", COVER_ASPECT_CLASS)}
      >
        {showFallback ? (
          <span className="flex h-full w-full items-center justify-center text-muted-foreground">
            <ImageOff className="h-6 w-6" aria-hidden="true" />
          </span>
        ) : (
          <img
            src={item.coverUrl ?? undefined}
            alt=""
            loading="lazy"
            decoding="async"
            className="oa-zoom h-full w-full object-cover"
            draggable={false}
            onError={() => setFailed(true)}
          />
        )}
        <HoverOverlay action={item.action ?? "open"} />
      </span>
      {item.progress != null ? <ProgressLine value={item.progress} /> : null}
      <strong className="mt-2 line-clamp-2 break-words font-bold leading-snug transition-colors duration-150 group-hover:text-accent-glow">
        {item.title}
      </strong>
      {item.subtitle || item.rating != null || item.watched ? (
        <span className="flex w-full items-center gap-1.5 text-[13px] text-muted-foreground">
          {item.watched ? (
            <span className="inline-flex items-center gap-1" data-episode-watched="true">
              <Check className="h-3.5 w-3.5 text-accent-glow" aria-hidden="true" />
              <span className="sr-only">Watched</span>
            </span>
          ) : null}
          {item.subtitle}
          {item.rating != null ? (
            <span className="ml-auto tabular-nums" title="Average score">
              {item.rating}
            </span>
          ) : null}
        </span>
      ) : null}
    </button>
  );
}

type ShowGridProps = {
  items: ShowCardItem[];
  className?: string;
};

export function ShowGrid({ items, className }: ShowGridProps) {
  return (
    <div className={cn(SHOW_GRID_CLASS, className)}>
      {items.map((item) => (
        <ShowCard key={item.id} layout="grid" item={item} />
      ))}
    </div>
  );
}
