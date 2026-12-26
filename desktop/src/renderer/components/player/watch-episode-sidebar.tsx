import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, ChevronRight, LayoutGrid, List, Search, X } from "lucide-react";
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { HoverOverlay } from "@/renderer/components/koma/hover-overlay";
import { WindowControls } from "@/renderer/components/koma/window-controls";
import { Button } from "@/renderer/components/ui/button";
import { Input } from "@/renderer/components/ui/input";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/renderer/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/renderer/components/ui/tooltip";
import { useOs } from "@/renderer/hooks/use-os";
import type {
  EpisodesState,
  RichEpisode,
  RichShowDetails,
} from "@/renderer/hooks/use-show-details";
import { cn } from "@/renderer/lib/utils";

type StreamMode = "sub" | "dub";
type ModeFilter = "all" | StreamMode;
type EpisodeView = "list" | "grid";

export type WatchSidebarEpisode = {
  index: number;
  title: string | null;
  thumbnail: string | null;
  hasSub: boolean;
  hasDub: boolean;
  /** Already watched to the end, according to watch history. */
  watched: boolean;
};

const SCROLL_PADDING = 14;
const ROW_GAP = 4;
const LIST_ROW_SIZE = 90;
const GRID_COLS = 5;
/** Side padding of the panel, `px-6` in the markup below. */
const PANEL_PADDING_X = 24;
const GRID_FALLBACK_WIDTH = 348;
const LIST_OVERSCAN = 10;
const GRID_OVERSCAN = 6;

function parseEpisodeIndex(episode: string, fallbackIndex: number): number {
  const parsed = Number(episode);
  return Number.isFinite(parsed) ? parsed : fallbackIndex + 1;
}

function indexesFromState(state: EpisodesState): number[] {
  if (state.status !== "loaded") return [];
  return state.episodes.map((episode, position) => parseEpisodeIndex(episode, position));
}

function gridTileSize(containerWidth: number): number {
  const width = containerWidth > 0 ? containerWidth : GRID_FALLBACK_WIDTH;
  const inner = Math.max(width - PANEL_PADDING_X * 2, GRID_COLS * 24);
  return (inner - ROW_GAP * (GRID_COLS - 1)) / GRID_COLS;
}

export function buildWatchSidebarEpisodes(
  details: RichShowDetails | null,
  episodesByMode: Record<StreamMode, EpisodesState>,
  fallbackThumbnail?: string | null,
  watchedEpisodes?: Set<number> | null
): WatchSidebarEpisode[] {
  const subIndexes = new Set<number>();
  const dubIndexes = new Set<number>();
  const richByIndex = new Map<number, RichEpisode>();

  for (const episode of details?.episodes.sub ?? []) {
    subIndexes.add(episode.index);
    if (!richByIndex.has(episode.index)) richByIndex.set(episode.index, episode);
  }
  for (const episode of details?.episodes.dub ?? []) {
    dubIndexes.add(episode.index);
    if (!richByIndex.has(episode.index)) richByIndex.set(episode.index, episode);
  }
  for (const index of indexesFromState(episodesByMode.sub)) subIndexes.add(index);
  for (const index of indexesFromState(episodesByMode.dub)) dubIndexes.add(index);

  const allIndexes = [...new Set([...subIndexes, ...dubIndexes])].sort((a, b) => a - b);

  const cover = fallbackThumbnail ?? details?.coverImage ?? details?.bannerImage ?? null;

  return allIndexes.map((index) => {
    const rich = richByIndex.get(index);
    return {
      index,
      title: rich?.title ?? null,
      thumbnail: rich?.thumbnail ?? cover,
      hasSub: subIndexes.has(index),
      hasDub: dubIndexes.has(index),
      // A null watched set means "history unknown", which must not be reported
      // as "unwatched" — it stays false here, matching the unmarked default.
      watched: watchedEpisodes?.has(index) ?? false,
    };
  });
}

function resolvePlayMode(
  item: WatchSidebarEpisode,
  filter: ModeFilter,
  currentMode: StreamMode
): StreamMode {
  if (filter === "sub" && item.hasSub) return "sub";
  if (filter === "dub" && item.hasDub) return "dub";
  if (currentMode === "sub" && item.hasSub) return "sub";
  if (currentMode === "dub" && item.hasDub) return "dub";
  return item.hasSub ? "sub" : "dub";
}

/** "Sub" / "Dub" under the title: plays that version of the episode. */
function ModeButton({
  mode,
  active,
  onClick,
}: {
  mode: StreamMode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Play ${mode === "sub" ? "subbed" : "dubbed"}`}
      aria-pressed={active}
      className={cn(
        "rounded text-[13px] capitalize underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:underline",
        active ? "text-accent-glow" : "text-muted-foreground"
      )}
    >
      {mode}
    </button>
  );
}

const EpisodeListRow = memo(function EpisodeListRow({
  item,
  isCurrent,
  currentMode,
  selecting,
  filter,
  onSelectEpisode,
}: {
  item: WatchSidebarEpisode;
  isCurrent: boolean;
  currentMode: StreamMode;
  selecting: boolean;
  filter: ModeFilter;
  onSelectEpisode: (episode: number, mode: StreamMode) => void;
}) {
  const mode = resolvePlayMode(item, filter, currentMode);
  const title = item.title?.trim() || `Episode ${item.index}`;
  /*
   * Only shown for episodes that are *not* the one playing. The playing episode
   * says so in words, and stacking two markers on the same row reads as a
   * contradiction rather than as extra information.
   */
  const showWatched = item.watched && !isCurrent;

  return (
    <div
      className="oa-row group flex h-full w-full items-center gap-3.5"
      {...(item.watched ? { "data-episode-watched": "true" } : {})}
    >
      {/*
        The picture repeats the action of the title next to it, so it is left out
        of the tab order: one stop per episode instead of two.
      */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => onSelectEpisode(item.index, mode)}
        className="oa-cut relative h-[74px] w-[132px] shrink-0 bg-muted [--cut:11px]"
      >
        {item.thumbnail ? (
          <img
            src={item.thumbnail}
            alt=""
            draggable={false}
            loading="lazy"
            decoding="async"
            className={cn("oa-zoom h-full w-full object-cover", showWatched && "oa-seen")}
          />
        ) : null}
        {isCurrent ? null : <HoverOverlay action="play" compact />}
      </button>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
        <button
          type="button"
          onClick={() => onSelectEpisode(item.index, mode)}
          aria-current={isCurrent ? "true" : undefined}
          title={title}
          className="w-full text-left underline-offset-4 outline-none focus-visible:underline"
        >
          <span
            className={cn(
              "flex items-center gap-2 font-display text-xl leading-tight transition-colors duration-150 group-hover:text-accent-glow",
              isCurrent && "text-accent-glow"
            )}
          >
            {item.index}
            {showWatched ? (
              <span className="inline-flex items-center gap-1 font-sans text-[13px] font-bold text-accent-glow">
                <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
                Watched
              </span>
            ) : null}
          </span>
          <strong className="line-clamp-2 text-sm font-bold leading-snug">{title}</strong>
        </button>
        {isCurrent && selecting ? (
          <span className="text-[13px] text-accent-glow">Loading…</span>
        ) : (
          <span className="flex items-center gap-3">
            {item.hasSub ? (
              <ModeButton
                mode="sub"
                active={isCurrent && currentMode === "sub"}
                onClick={() => onSelectEpisode(item.index, "sub")}
              />
            ) : null}
            {item.hasDub ? (
              <ModeButton
                mode="dub"
                active={isCurrent && currentMode === "dub"}
                onClick={() => onSelectEpisode(item.index, "dub")}
              />
            ) : null}
            {isCurrent ? <span className="text-[13px] text-accent-glow">Now playing</span> : null}
          </span>
        )}
      </div>
    </div>
  );
});

const EpisodeGridCell = memo(function EpisodeGridCell({
  item,
  isCurrent,
  filter,
  currentMode,
  onSelectEpisode,
}: {
  item: WatchSidebarEpisode;
  isCurrent: boolean;
  filter: ModeFilter;
  currentMode: StreamMode;
  onSelectEpisode: (episode: number, mode: StreamMode) => void;
}) {
  const mode = resolvePlayMode(item, filter, currentMode);
  const showWatched = item.watched && !isCurrent;
  return (
    <button
      type="button"
      onClick={() => onSelectEpisode(item.index, mode)}
      aria-current={isCurrent ? "true" : undefined}
      aria-label={showWatched ? `Episode ${item.index}, watched` : `Episode ${item.index}`}
      {...(item.watched ? { "data-episode-watched": "true" } : {})}
      className={cn(
        "oa-slant h-full w-full font-display text-[17px] tabular-nums outline-none focus-visible:underline focus-visible:underline-offset-4",
        isCurrent
          ? "text-white"
          : "[--oa-slant-fill-hover:hsl(var(--accent))] [--oa-slant-fill:hsl(var(--muted))]",
        showWatched && "text-muted-foreground"
      )}
    >
      {item.index}
      {showWatched ? (
        <Check
          aria-hidden="true"
          className="pointer-events-none absolute right-1.5 top-1 h-3 w-3 text-accent-glow"
        />
      ) : null}
    </button>
  );
});

interface WatchEpisodeSidebarProps {
  episodes: WatchSidebarEpisode[];
  currentEpisode: number;
  currentMode: StreamMode;
  loading: boolean;
  selecting: boolean;
  onSelectEpisode: (episode: number, mode: StreamMode) => void;
  /**
   * Opens the series page. Exposed here so the sidebar header — which names the
   * show, not the episode — can link to it: from the player the series is the one
   * thing you cannot otherwise reach without going back.
   */
  onOpenShow?: () => void;
  /** Series name shown in the header. */
  showName?: string | null;
}

export function WatchEpisodeSidebar({
  episodes,
  currentEpisode,
  currentMode,
  loading,
  selecting,
  onSelectEpisode,
  onOpenShow,
  showName,
}: WatchEpisodeSidebarProps) {
  const [view, setView] = useState<EpisodeView>("list");
  const [filter, setFilter] = useState<ModeFilter>("all");
  const [query, setQuery] = useState("");
  const [scrollWidth, setScrollWidth] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isWindows = useOs() === "win32";

  const showModeFilter = useMemo(() => {
    let hasSub = false;
    let hasDub = false;
    for (const episode of episodes) {
      if (episode.hasSub) hasSub = true;
      if (episode.hasDub) hasDub = true;
      if (hasSub && hasDub) return true;
    }
    return false;
  }, [episodes]);

  const visibleEpisodes = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return episodes.filter((item) => {
      if (filter === "sub" && !item.hasSub) return false;
      if (filter === "dub" && !item.hasDub) return false;
      if (!normalizedQuery) return true;
      return (
        String(item.index).includes(normalizedQuery) ||
        String(item.index).padStart(2, "0").includes(normalizedQuery) ||
        `episode ${item.index}`.includes(normalizedQuery) ||
        `ep ${String(item.index).padStart(2, "0")}`.includes(normalizedQuery) ||
        (item.title ?? "").toLowerCase().includes(normalizedQuery)
      );
    });
  }, [episodes, filter, query]);

  const gridRows = Math.ceil(visibleEpisodes.length / GRID_COLS);
  const tileSize = gridTileSize(scrollWidth);
  const isList = view === "list";
  const isGrid = view === "grid";
  const hasItems = visibleEpisodes.length > 0;

  const listVirtualizer = useVirtualizer({
    count: isList && hasItems ? visibleEpisodes.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LIST_ROW_SIZE,
    overscan: LIST_OVERSCAN,
    paddingStart: SCROLL_PADDING,
    paddingEnd: SCROLL_PADDING,
    gap: ROW_GAP,
    getItemKey: (index) => visibleEpisodes[index]?.index ?? index,
    enabled: isList && hasItems,
  });

  const gridVirtualizer = useVirtualizer({
    count: isGrid && hasItems ? gridRows : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => tileSize,
    overscan: GRID_OVERSCAN,
    paddingStart: SCROLL_PADDING,
    paddingEnd: SCROLL_PADDING,
    gap: ROW_GAP,
    enabled: isGrid && hasItems,
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setScrollWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (isGrid) gridVirtualizer.measure();
  }, [isGrid, tileSize, gridVirtualizer]);

  const currentItemIndex = useMemo(
    () => visibleEpisodes.findIndex((item) => item.index === currentEpisode),
    [visibleEpisodes, currentEpisode]
  );

  useLayoutEffect(() => {
    if (currentItemIndex < 0) return;
    if (isList) {
      listVirtualizer.scrollToIndex(currentItemIndex, { align: "auto" });
      return;
    }
    gridVirtualizer.scrollToIndex(Math.floor(currentItemIndex / GRID_COLS), {
      align: "auto",
    });
  }, [currentItemIndex, isList, listVirtualizer, gridVirtualizer]);

  return (
    <TooltipProvider delayDuration={200}>
      <aside
        aria-label="Episodes"
        className="relative flex h-[min(42vh,28rem)] min-h-0 w-full shrink-0 flex-col bg-background lg:h-full lg:w-[348px]"
      >
        {/*
          The player has no title bar, so this strip is where the window is dragged
          and closed. In a narrow window the panel moves under the video and the
          buttons go to the window's corner instead.
        */}
        <div className="draglayer hidden h-12 shrink-0 lg:block" />
        {isWindows ? (
          <WindowControls className="fixed right-2.5 top-2 z-30 max-lg:text-white" />
        ) : null}

        <div className="flex shrink-0 flex-col gap-1 px-6 max-lg:pt-4">
          {/*
            Series link. The sidebar lists episodes, so the show itself had no way
            back to its own page from the player; this makes the name the way out.
          */}
          {showName ? (
            onOpenShow ? (
              <button
                type="button"
                onClick={onOpenShow}
                data-show-page-link="true"
                title={`Open the series page for ${showName}`}
                className="flex w-full items-center gap-1 text-left text-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:underline"
              >
                <span className="line-clamp-1">{showName}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            ) : (
              <p className="line-clamp-1 text-sm text-muted-foreground">{showName}</p>
            )
          ) : null}
          <div className="flex items-center">
            <h2 className="font-display text-2xl leading-tight">Episodes</h2>
            <span className="pl-3 text-sm tabular-nums text-muted-foreground">
              {episodes.length}
            </span>
            <div className="-mr-2.5 ml-auto flex items-center text-muted-foreground">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setView(isGrid ? "list" : "grid")}
                    aria-label={isGrid ? "Show as a list" : "Show numbers only"}
                  >
                    {isGrid ? <List strokeWidth={1.7} /> : <LayoutGrid strokeWidth={1.7} />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{isGrid ? "Show as a list" : "Show numbers only"}</TooltipContent>
              </Tooltip>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => {
                  // Closing also clears it: a hidden filter would look like missing episodes.
                  setSearchOpen((open) => !open);
                  setQuery("");
                }}
                aria-label={searchOpen ? "Close search" : "Search episodes"}
                aria-expanded={searchOpen}
              >
                {searchOpen ? <X strokeWidth={1.7} /> : <Search strokeWidth={1.7} />}
              </Button>
            </div>
          </div>

          {searchOpen ? (
            <Input
              value={query}
              autoFocus
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Number or title"
              aria-label="Search episodes"
              className="mt-1 h-9 text-sm"
            />
          ) : null}

          {showModeFilter ? (
            <Tabs
              value={filter}
              onValueChange={(value) => {
                if (value === "all" || value === "sub" || value === "dub") setFilter(value);
              }}
            >
              <TabsList>
                <TabsTrigger value="all">All</TabsTrigger>
                <TabsTrigger value="sub">Sub</TabsTrigger>
                <TabsTrigger value="dub">Dub</TabsTrigger>
              </TabsList>
            </Tabs>
          ) : null}
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          {loading && episodes.length === 0 ? (
            view === "list" ? (
              <ul
                className="flex flex-col gap-4 px-6 py-4"
                aria-busy="true"
                aria-label="Loading episodes"
              >
                {Array.from({ length: 8 }, (_, index) => (
                  <li key={index}>
                    <Skeleton className="h-[74px] w-full" />
                  </li>
                ))}
              </ul>
            ) : (
              <div
                className="grid grid-cols-5 gap-1 px-6 py-4"
                aria-busy="true"
                aria-label="Loading episodes"
              >
                {Array.from({ length: 15 }, (_, index) => (
                  <Skeleton key={index} className="aspect-square" />
                ))}
              </div>
            )
          ) : visibleEpisodes.length === 0 ? (
            <p className="px-6 py-4 text-muted-foreground">
              {episodes.length === 0 ? "No episodes available." : "No matching episodes."}
            </p>
          ) : isGrid ? (
            <div
              className="relative w-full"
              style={{ height: `${gridVirtualizer.getTotalSize()}px` }}
            >
              {gridVirtualizer.getVirtualItems().map((virtualRow) => {
                const start = virtualRow.index * GRID_COLS;
                const rowItems = visibleEpisodes.slice(start, start + GRID_COLS);
                return (
                  <div
                    key={virtualRow.key}
                    className="absolute left-0 w-full px-6"
                    style={{
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <div className="grid h-full grid-cols-5 gap-1">
                      {rowItems.map((item) => (
                        <EpisodeGridCell
                          key={item.index}
                          item={item}
                          isCurrent={item.index === currentEpisode}
                          filter={filter}
                          currentMode={currentMode}
                          onSelectEpisode={onSelectEpisode}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="relative w-full"
              style={{ height: `${listVirtualizer.getTotalSize()}px` }}
            >
              {listVirtualizer.getVirtualItems().map((virtualRow) => {
                const item = visibleEpisodes[virtualRow.index];
                if (!item) return null;
                return (
                  <div
                    key={virtualRow.key}
                    className="absolute left-0 w-full px-6"
                    style={{
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <EpisodeListRow
                      item={item}
                      isCurrent={item.index === currentEpisode}
                      currentMode={currentMode}
                      selecting={selecting}
                      filter={filter}
                      onSelectEpisode={onSelectEpisode}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </TooltipProvider>
  );
}
