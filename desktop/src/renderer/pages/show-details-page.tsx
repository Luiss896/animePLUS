import { ArrowLeft, Play, Search, Users } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { AniListListControls } from "@/renderer/components/anilist-list-controls";
import { useShowGreeting } from "@/renderer/components/easter-eggs/easter-eggs";
import { EpisodeGrid } from "@/renderer/components/episode-grid";
import { HalftoneImage } from "@/renderer/components/koma/halftone-image";
import { PAGE_CLASS } from "@/renderer/components/page-header";
import { Button } from "@/renderer/components/ui/button";
import { Input } from "@/renderer/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/renderer/components/ui/select";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/renderer/components/ui/tabs";
import { useGoBack } from "@/renderer/hooks/use-go-back";
import { useShowDetails } from "@/renderer/hooks/use-show-details";
import { useWatchedEpisodes, showIdCandidates } from "@/renderer/hooks/use-watched-episodes";
import { stripAniListDescription } from "@/renderer/lib/anilist-helpers";
import { cn } from "@/renderer/lib/utils";
import type { StreamProviderName } from "@/shared/stream-providers";
import type { AniListMediaListStatus, Show } from "@/shared/types";

const SHOW_DETAILS_SKELETON_CARDS = 8;

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="group -ml-1 flex h-9 w-fit items-center gap-2 rounded px-1 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:underline focus-visible:underline-offset-4"
    >
      <ArrowLeft
        className="h-5 w-5 transition-transform duration-200 group-hover:-translate-x-1"
        strokeWidth={1.7}
        aria-hidden="true"
      />
      Back
    </button>
  );
}

function ShowDetailsSkeleton({ onBack }: { onBack: () => void }) {
  return (
    <div className={cn(PAGE_CLASS, "gap-4")} aria-busy="true" aria-label="Loading show details">
      <BackButton onBack={onBack} />
      <div className="grid grid-cols-[270px_minmax(0,1fr)] items-center gap-12">
        <Skeleton className="h-[382px]" />
        <div className="flex flex-col gap-5">
          <Skeleton className="h-14 w-3/5" />
          <Skeleton className="h-5 w-2/5" />
          <Skeleton className="h-24 w-full max-w-[640px]" />
          <Skeleton className="h-11 w-44" />
        </div>
      </div>
      <div className="mt-11 grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-x-4 gap-y-8">
        {Array.from({ length: SHOW_DETAILS_SKELETON_CARDS }, (_, i) => (
          <Skeleton key={i} className="aspect-video w-full" />
        ))}
      </div>
    </div>
  );
}

interface LocationState {
  anime?: Show;
  /**
   * Provider that issued the id being opened.
   *
   * Provider ids are only meaningful to the host that produced them, and the
   * configured default may be a different one (a show opened while AnimeUnity was
   * active, revisited later with HiAnime as the default). Without this the lookup
   * tries the id on the wrong host and the page fails with a 404/405 instead of
   * showing the episodes.
   */
  provider?: StreamProviderName;
}

type AnimeMode = "sub" | "dub";
type EpisodeSort = "newest" | "oldest";

const MODES: AnimeMode[] = ["sub", "dub"];

/** AniList sends enums in capitals: `NOT_YET_RELEASED` reads as "Not yet released". */
function titleCase(value: string): string {
  const words = value.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function ShowDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack();
  const state = location.state as LocationState | null;

  const [playingEpisode, setPlayingEpisode] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<AnimeMode>(state?.anime?.mode ?? "sub");
  const [episodeQuery, setEpisodeQuery] = useState("");
  const [episodeSort, setEpisodeSort] = useState<EpisodeSort>("newest");
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const providerIdFromQuery = new URLSearchParams(location.search).get("providerId") ?? undefined;

  const anime =
    state?.anime ??
    (id && providerIdFromQuery
      ? {
          id,
          providerId: providerIdFromQuery,
          name: "",
          episodeCount: 0,
          mode: "sub" as const,
        }
      : null);

  useEffect(() => {
    setActiveMode(anime?.mode ?? "sub");
  }, [anime?.id, anime?.mode]);

  const {
    details,
    episodesByMode,
    loading,
    error,
    provider: detailsProvider,
  } = useShowDetails(id, anime?.providerId, state?.provider);

  const anilistMediaId = details?.anilistMediaId ?? null;
  const hasAniListId = anilistMediaId != null && anilistMediaId > 0;

  /*
   * Watched episodes for this show. History records the provider-native id while
   * this route may carry any of three ids (route `id`, the `providerId` query
   * parameter and the AniList media id), so all of them are offered and the first
   * that matches wins. `null` means "unknown" (history not read yet, or this show
   * has never been opened), never "nothing watched".
   */
  const { watchedFor } = useWatchedEpisodes();
  const watchedEpisodes = watchedFor(
    showIdCandidates(id, anime?.providerId, details?.providerId, anilistMediaId)
  );

  useShowGreeting(details?.title.english ?? details?.title.romaji);

  useEffect(() => {
    const nextSubEpisodes =
      episodesByMode.sub.status === "loaded" ? episodesByMode.sub.episodes : [];
    const nextDubEpisodes =
      episodesByMode.dub.status === "loaded" ? episodesByMode.dub.episodes : [];
    const preferredMode = anime?.mode ?? "sub";
    const preferredEpisodes = preferredMode === "sub" ? nextSubEpisodes : nextDubEpisodes;
    const fallbackEpisodes = preferredMode === "sub" ? nextDubEpisodes : nextSubEpisodes;

    if (preferredEpisodes.length === 0 && fallbackEpisodes.length > 0) {
      setActiveMode(preferredMode === "sub" ? "dub" : "sub");
    }
  }, [anime?.mode, episodesByMode.dub, episodesByMode.sub]);

  const playEpisode = useCallback(
    (episode: string) => {
      setPlayingEpisode(episode);

      navigate("/watch", {
        state: {
          episode: {
            id: details?.id || id,
            providerId: details?.providerId || anime?.providerId,
            title: {
              english: details?.title.english,
              romanji: details?.title.romaji,
              native: details?.title.native,
            },
            thumbnail: details?.coverImage,
            index: Number(episode),
            mode: activeMode,
          },
          /*
           * The host that actually answered for this provider id, not the host
           * configured now: ids are host-specific, and the setting may have
           * changed since this page was opened. Carrying it lets the watch page
           * request the stream from the host that can serve it.
           */
          ...(detailsProvider ? { providerOverride: detailsProvider } : {}),
        },
      });
      setPlayingEpisode(null);
    },
    [
      navigate,
      details?.id,
      details?.providerId,
      details?.title.english,
      details?.title.romaji,
      details?.title.native,
      details?.coverImage,
      activeMode,
      id,
      anime?.providerId,
      detailsProvider,
    ]
  );

  if (!id) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
        <p className="text-muted-foreground">No anime selected.</p>
        <Button type="button" variant="outline" onClick={goBack}>
          Back
        </Button>
      </div>
    );
  }

  if (loading && !details) {
    return <ShowDetailsSkeleton onBack={goBack} />;
  }

  if (error && !details) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
        <p className="text-destructive" role="alert">
          {error}
        </p>
        <Button type="button" variant="outline" onClick={goBack}>
          Back
        </Button>
      </div>
    );
  }

  const displayName =
    details?.title.english ??
    details?.title.romaji ??
    details?.title.native ??
    anime?.name ??
    "Unknown";
  const subEpisodes = episodesByMode.sub.status === "loaded" ? episodesByMode.sub.episodes : [];
  const dubEpisodes = episodesByMode.dub.status === "loaded" ? episodesByMode.dub.episodes : [];
  const hasSub = subEpisodes.length > 0;
  const hasDub = dubEpisodes.length > 0;
  const tabs = MODES.filter((mode) => (mode === "sub" ? hasSub : hasDub));
  const episodes = activeMode === "sub" ? subEpisodes : dubEpisodes;
  const richEpisodes =
    activeMode === "sub" ? (details?.episodes.sub ?? []) : (details?.episodes.dub ?? []);
  const episodeCards = episodes.map((episode, position) => {
    const richEpisode = richEpisodes[position];
    const parsedIndex = Number(episode);
    const index = Number.isFinite(parsedIndex) ? parsedIndex : position + 1;
    return {
      episode,
      index,
      title: richEpisode?.title ?? null,
      thumbnail: richEpisode?.thumbnail ?? details.bannerImage ?? details?.coverImage ?? null,
    };
  });
  const watchedCount = episodeCards.filter((item) => watchedEpisodes?.has(item.index)).length;
  const normalizedEpisodeQuery = episodeQuery.trim().toLowerCase();
  const visibleEpisodeCards = [...episodeCards]
    .filter((item) => {
      if (!normalizedEpisodeQuery) return true;
      return (
        `episode ${item.index}`.toLowerCase().includes(normalizedEpisodeQuery) ||
        (item.title ?? "").toLowerCase().includes(normalizedEpisodeQuery)
      );
    })
    .sort((a, b) => (episodeSort === "newest" ? b.index - a.index : a.index - b.index));
  const activeState = episodesByMode[activeMode];
  const isAnyEpisodesLoading =
    episodesByMode.sub.status === "loading" || episodesByMode.dub.status === "loading";
  const allModesFailed =
    episodesByMode.sub.status === "error" && episodesByMode.dub.status === "error";
  const score = details?.averageScore ? (details.averageScore / 10).toFixed(1) : null;
  const episodeTotal = Math.max(subEpisodes.length, dubEpisodes.length);
  const detailMeta = [
    details?.season && details?.seasonYear
      ? `${titleCase(details.season)} ${details.seasonYear}`
      : null,
    episodeTotal > 0
      ? `${episodeTotal} ${episodeTotal === 1 ? "episode" : "episodes"}${
          details?.duration ? ` of ${details.duration} min` : ""
        }`
      : details?.duration
        ? `${details.duration} min`
        : null,
    score ? `Score ${score}` : null,
    details?.status ? titleCase(details.status) : null,
  ].filter((entry): entry is string => Boolean(entry));

  const coverImage = details?.coverImage ?? details?.bannerImage ?? null;
  const description = stripAniListDescription(details?.description);

  return (
    <div className={cn(PAGE_CLASS, "relative gap-4")}>
      {details?.bannerImage ? (
        <div aria-hidden="true" className="oa-backdrop">
          <HalftoneImage src={details.bannerImage} />
        </div>
      ) : null}
      <BackButton onBack={goBack} />

      <section
        className={cn(
          "grid items-center gap-12",
          coverImage && "grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[270px_minmax(0,1fr)]"
        )}
      >
        {coverImage ? (
          <div className="group">
            <div className="oa-tilt relative overflow-hidden">
              <img
                src={coverImage}
                draggable={false}
                alt=""
                className="aspect-[270/382] w-full object-cover"
              />
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col gap-[18px]">
          <h1 className="oa-heading font-display text-[42px] leading-[1.12] xl:text-[50px]">
            {displayName}
          </h1>

          <div className="flex flex-wrap gap-x-[26px] gap-y-1 text-muted-foreground">
            {detailMeta.map((entry) => (
              <span key={entry}>{entry}</span>
            ))}
          </div>

          {description ? (
            <div className="flex max-w-[640px] flex-col items-start gap-1.5">
              <p
                className={cn(
                  "text-base leading-[1.65]",
                  // Collapsed by default so the episode list stays on screen.
                  !descriptionExpanded && "line-clamp-4"
                )}
              >
                {description}
              </p>
              <button
                type="button"
                onClick={() => setDescriptionExpanded((v) => !v)}
                className="text-sm text-accent-glow underline-offset-4 outline-none hover:underline focus-visible:underline"
              >
                {descriptionExpanded ? "Show less" : "Read more"}
              </button>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pl-1 pt-2">
            <Button
              type="button"
              size="lg"
              onClick={() => {
                if (episodes[0]) {
                  playEpisode(episodes[0]);
                }
              }}
              disabled={!episodes[0]}
            >
              <Play className="!size-3.5 fill-current" aria-hidden="true" />
              Watch now
            </Button>
            {hasAniListId && anilistMediaId != null && (
              <AniListListControls
                mediaId={anilistMediaId}
                listEntryId={details?.anilistListEntry?.id}
                listStatus={details?.anilistListEntry?.status as AniListMediaListStatus | undefined}
                isFavourite={details?.anilistIsFavourite}
              />
            )}
            <Button variant="ghost" className="px-2" asChild>
              <Link to="/party">
                <Users aria-hidden="true" />
                Watch together
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="mt-11 flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
          <div className="flex items-baseline gap-3.5">
            <h2 className="font-display text-2xl">Episodes</h2>
            {watchedCount > 0 ? (
              <span className="text-sm tabular-nums text-muted-foreground">
                {watchedCount} of {episodes.length} watched
              </span>
            ) : null}
          </div>
          {tabs.length > 0 && (
            <Tabs
              value={activeMode}
              onValueChange={(value) => {
                if (value === "sub" || value === "dub") setActiveMode(value);
              }}
            >
              <TabsList>
                {tabs.map((mode) => (
                  <TabsTrigger key={mode} value={mode} className="capitalize">
                    {mode}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
          <div className="ml-auto flex items-center gap-7">
            <Select
              value={episodeSort}
              onValueChange={(value) => setEpisodeSort(value as EpisodeSort)}
            >
              <SelectTrigger className="text-muted-foreground" aria-label="Episode order">
                <SelectValue placeholder="Sort" />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="newest">Newest first</SelectItem>
                <SelectItem value="oldest">Oldest first</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative w-[230px]">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={episodeQuery}
                onChange={(event) => setEpisodeQuery(event.target.value)}
                placeholder="Number or title"
                aria-label="Search episodes"
                className="h-9 pl-10 text-sm"
              />
            </div>
          </div>
        </div>

        {isAnyEpisodesLoading && <p className="text-muted-foreground">Loading episodes…</p>}
        {!isAnyEpisodesLoading && activeState.status === "error" && !allModesFailed && (
          <p className="text-destructive">{activeState.message}</p>
        )}
        {!isAnyEpisodesLoading && tabs.length === 0 && !allModesFailed && (
          <p className="text-muted-foreground">No episodes available.</p>
        )}
        {!isAnyEpisodesLoading && allModesFailed && (
          <p className="text-destructive">Failed to load episodes for both sub and dub.</p>
        )}
        {visibleEpisodeCards.length > 0 && (
          <EpisodeGrid
            items={visibleEpisodeCards.map(({ episode, index, thumbnail, title }) => ({
              key: `${activeMode}-${episode}`,
              thumbnailUrl: thumbnail,
              episodeIndex: index,
              title,
              watched: watchedEpisodes?.has(index) ?? false,
              onClick: () => playEpisode(episode),
              disabled: playingEpisode === episode,
            }))}
          />
        )}
        {!isAnyEpisodesLoading && visibleEpisodeCards.length === 0 && episodes.length > 0 && (
          <p className="text-muted-foreground">No matching episodes.</p>
        )}
      </section>
    </div>
  );
}
