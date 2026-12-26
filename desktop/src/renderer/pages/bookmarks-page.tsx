import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useAniListConnectDialog } from "@/renderer/components/anilist-connect-dialog";
import {
  COVER_ASPECT_CLASS,
  SHOW_GRID_CLASS,
  ShowGrid,
  type ShowCardItem,
} from "@/renderer/components/show-grid";
import { EmptyState } from "@/renderer/components/koma/empty-state";
import { PAGE_CLASS, PageHeader } from "@/renderer/components/page-header";
import { Button } from "@/renderer/components/ui/button";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/renderer/components/ui/tabs";
import { useAniListStatus } from "@/renderer/hooks/use-anilist-status";
import {
  ANILIST_LIST_STATUS_LABELS,
  anilistCoverUrl,
  anilistMediaTitle,
  resolveProviderForAniListMedia,
} from "@/renderer/lib/anilist-helpers";
import { cn } from "@/renderer/lib/utils";
import type {
  AniListFavouriteMedia,
  AniListListEntry,
  AniListListMedia,
  AniListMediaListStatus,
} from "@/shared/types";

type BookmarksTab = "watching" | "planning" | "completed" | "likes";

const TAB_STATUS: Record<Exclude<BookmarksTab, "likes">, AniListMediaListStatus> = {
  watching: "CURRENT",
  planning: "PLANNING",
  completed: "COMPLETED",
};

const GRID_SKELETON_COUNT = 12;

function BookmarksGridSkeleton() {
  return (
    <div className={SHOW_GRID_CLASS} aria-busy="true" aria-label="Loading bookmarks">
      {Array.from({ length: GRID_SKELETON_COUNT }, (_, i) => (
        <Skeleton key={i} className={cn("w-full", COVER_ASPECT_CLASS)} />
      ))}
    </div>
  );
}

/** Second line and progress of a list entry: "Episode 3 of 12", "Rewatching, …". */
function listEntryDetails(entry: AniListListEntry): Pick<ShowCardItem, "subtitle" | "progress"> {
  const total = entry.media.episodes;
  const parts: string[] = [];
  if (entry.status === "REPEATING") parts.push("Rewatching");
  if (entry.progress > 0) {
    parts.push(total ? `Episode ${entry.progress} of ${total}` : `Episode ${entry.progress}`);
  } else if (total) {
    parts.push(`${total} episodes`);
  }
  return {
    subtitle: parts.length > 0 ? parts.join(", ") : undefined,
    progress: entry.progress > 0 && total ? entry.progress / total : undefined,
  };
}

function mediaToCardItem(
  media: AniListListMedia,
  details: Pick<ShowCardItem, "subtitle" | "progress">,
  onNavigate: (media: AniListListMedia) => void
): ShowCardItem {
  const rating =
    media.averageScore != null ? Number((media.averageScore / 10).toFixed(1)) : undefined;
  return {
    id: String(media.id),
    title: anilistMediaTitle(media),
    coverUrl: anilistCoverUrl(media),
    rating,
    ...details,
    onClick: () => onNavigate(media),
  };
}

export function BookmarksPage() {
  const navigate = useNavigate();
  const {
    status: anilistStatus,
    loading: statusLoading,
    refresh: refreshAniListStatus,
  } = useAniListStatus();
  const { dialog: connectDialog, openConnect } = useAniListConnectDialog(() => {
    void refreshAniListStatus();
  });
  const [activeTab, setActiveTab] = useState<BookmarksTab>("watching");
  const [entries, setEntries] = useState<AniListListEntry[]>([]);
  const [favourites, setFavourites] = useState<AniListFavouriteMedia[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [navigatingId, setNavigatingId] = useState<number | null>(null);

  /** The tab asked for last: a slower answer for another one must not replace it. */
  const latestTabRef = useRef<BookmarksTab | null>(null);

  const loadTab = useCallback(
    async (tab: BookmarksTab) => {
      if (!anilistStatus.connected) return;
      latestTabRef.current = tab;
      setLoading(true);
      setError(null);
      try {
        if (tab === "likes") {
          const result = await window.anilist.getFavourites();
          if (latestTabRef.current !== tab) return;
          setFavourites(result.media);
          setEntries([]);
        } else {
          const result = await window.anilist.getMediaList(TAB_STATUS[tab]);
          if (latestTabRef.current !== tab) return;
          setEntries(result.entries);
          setFavourites([]);
        }
      } catch (e) {
        if (latestTabRef.current !== tab) return;
        setError(e instanceof Error ? e.message : "Failed to load bookmarks.");
        setEntries([]);
        setFavourites([]);
      } finally {
        if (latestTabRef.current === tab) setLoading(false);
      }
    },
    [anilistStatus.connected]
  );

  useEffect(() => {
    if (anilistStatus.connected) {
      void loadTab(activeTab);
    }
  }, [activeTab, anilistStatus.connected, loadTab]);

  const handleNavigate = useCallback(
    (media: AniListListMedia) => {
      void (async () => {
        setNavigatingId(media.id);
        try {
          const resolved = await resolveProviderForAniListMedia(media);
          if (!resolved) {
            setError(`Could not find a stream source for "${anilistMediaTitle(media)}".`);
            return;
          }
          navigate(`/show/${media.id}?providerId=${encodeURIComponent(resolved.providerId)}`);
        } finally {
          setNavigatingId(null);
        }
      })();
    },
    [navigate]
  );

  if (statusLoading) {
    return (
      <div className={PAGE_CLASS}>
        <BookmarksGridSkeleton />
      </div>
    );
  }

  if (!anilistStatus.connected) {
    return (
      <>
        <div className={cn(PAGE_CLASS, "gap-7")}>
          <PageHeader
            title="Bookmarks"
            description="Connect your AniList account to sync your watching, planning, completed, and liked anime."
          />
          <Button type="button" size="lg" className="ml-1 w-fit" onClick={openConnect}>
            Connect AniList
          </Button>
        </div>
        {connectDialog}
      </>
    );
  }

  const listItems = entries.map((entry) =>
    mediaToCardItem(entry.media, listEntryDetails(entry), handleNavigate)
  );
  const likeItems = favourites.map((media) =>
    mediaToCardItem(
      media,
      { subtitle: media.episodes ? `${media.episodes} episodes` : undefined },
      handleNavigate
    )
  );
  const activeItems = activeTab === "likes" ? likeItems : listItems;
  const isEmpty = !loading && activeItems.length === 0;

  return (
    <div className={cn(PAGE_CLASS, "gap-5")}>
      <PageHeader title="Bookmarks" description="Your AniList list." />

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (
            value === "watching" ||
            value === "planning" ||
            value === "completed" ||
            value === "likes"
          ) {
            setActiveTab(value);
          }
        }}
      >
        <TabsList className="mb-7">
          <TabsTrigger value="watching">{ANILIST_LIST_STATUS_LABELS.CURRENT}</TabsTrigger>
          <TabsTrigger value="planning">{ANILIST_LIST_STATUS_LABELS.PLANNING}</TabsTrigger>
          <TabsTrigger value="completed">{ANILIST_LIST_STATUS_LABELS.COMPLETED}</TabsTrigger>
          <TabsTrigger value="likes">Likes</TabsTrigger>
        </TabsList>

        {error && (
          <p className="mb-4 text-destructive" role="alert">
            {error}
          </p>
        )}

        {navigatingId != null && (
          <p className="mb-4 text-muted-foreground">Finding stream source…</p>
        )}

        <TabsContent value={activeTab} className="mt-0">
          {loading ? (
            <BookmarksGridSkeleton />
          ) : isEmpty ? (
            <EmptyState>
              {activeTab === "likes"
                ? "No liked anime yet. Favourite shows from their details page."
                : `No anime in ${activeTab === "watching" ? "your watching list" : activeTab === "planning" ? "your planning list" : "your completed list"}.`}
            </EmptyState>
          ) : (
            <ShowGrid items={activeItems} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
