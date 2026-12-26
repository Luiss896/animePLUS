import React from "react";

import { EpisodeCard, type EpisodeCardProps } from "@/renderer/components/episode-card";

export type EpisodeGridItem = Pick<
  EpisodeCardProps,
  "thumbnailUrl" | "episodeIndex" | "title" | "watched" | "onClick" | "disabled"
> & { key: string };

/** Only the first cards enter one after the other; a long list must not make you wait. */
const STAGGERED_CARDS = 12;

/**
 * Episodes of a series. Every card has the same size, so numbers and titles line
 * up and can be scanned down a column.
 */
export function EpisodeGrid({ items }: { items: EpisodeGridItem[] }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-x-4 gap-y-8">
      {items.map(({ key, ...card }, position) => (
        <li
          key={key}
          className="oa-stagger min-w-0"
          style={{ "--oa-i": Math.min(position, STAGGERED_CARDS) } as React.CSSProperties}
        >
          <EpisodeCard {...card} />
        </li>
      ))}
    </ul>
  );
}
