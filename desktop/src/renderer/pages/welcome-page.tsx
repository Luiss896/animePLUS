import { Search } from "lucide-react";
import React, { useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";

import { ContinuePanels, historyEntryLabel } from "@/renderer/components/continue-panels";
import { EpisodeCard } from "@/renderer/components/episode-card";
import { HorizontalCarousel } from "@/renderer/components/horizontal-carousel";
import { HalftoneImage } from "@/renderer/components/koma/halftone-image";
import { HoverOverlay } from "@/renderer/components/koma/hover-overlay";
import { InkImage } from "@/renderer/components/koma/ink-image";
import { Reveal } from "@/renderer/components/koma/reveal";
import { PAGE_CLASS } from "@/renderer/components/page-header";
import { SectionHeading } from "@/renderer/components/section-heading";
import { COVER_ASPECT_CLASS } from "@/renderer/components/show-grid";
import { Button } from "@/renderer/components/ui/button";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { useContinueWatching } from "@/renderer/hooks/use-continue-watching";
import { useNextAiring } from "@/renderer/hooks/use-next-airing";
import { useOpenAniListShow } from "@/renderer/hooks/use-open-anilist-show";
import { usePopularSeason } from "@/renderer/hooks/use-popular-season";
import { useResumeHistoryEntry } from "@/renderer/hooks/use-resume-history-entry";
import { showIdCandidates, useWatchedEpisodes } from "@/renderer/hooks/use-watched-episodes";
import { useWelcomeRecentlyUploaded } from "@/renderer/hooks/use-welcome-recent-uploads";
import {
  anilistCoverUrl,
  anilistMediaTitle,
  stripAniListDescription,
} from "@/renderer/lib/anilist-helpers";
import { cn } from "@/renderer/lib/utils";
import type { AniListListMedia, AniListShowDetails, Episode, HistoryEntry } from "@/shared/types";
import type { AiringShow } from "@/shared/upcoming-seasons-types";

const RECENT_PAGE_SIZE = 12;
/** Entries drawn as manga panels; the rest follow in a row underneath. */
const PANEL_COUNT = 3;
const NEXT_AIRING_COUNT = 4;

/** The popular list types its id as optional, the title helpers do not. */
function popularMedia(show: AniListShowDetails): AniListListMedia {
  return { ...show, id: show.id ?? 0 };
}

function CoverRowSkeleton({ label, count = 7 }: { label: string; count?: number }) {
  return (
    <div className="flex gap-6 overflow-hidden" aria-busy="true" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={cn("w-[180px] flex-shrink-0", COVER_ASPECT_CLASS)} />
      ))}
    </div>
  );
}

/** Opening of the page while there is no history: the season's most popular show. */
function SeasonPanel({ show, onFind }: { show: AniListShowDetails; onFind: (t: string) => void }) {
  const media = popularMedia(show);
  const title = anilistMediaTitle(media);
  const image = show.bannerImage ?? anilistCoverUrl(media);
  const description = stripAniListDescription(show.description);

  return (
    <section
      aria-label="Popular this season"
      className="grid h-[440px] grid-cols-[minmax(250px,330px)_minmax(0,1fr)] gap-[22px]"
    >
      <div className="flex flex-col justify-center gap-[18px]">
        <h1 className="oa-heading line-clamp-3 pb-1.5 font-display text-[46px] leading-[1.12]">
          {title}
        </h1>
        {description ? <p className="line-clamp-4 text-muted-foreground">{description}</p> : null}
        <div className="pl-1 pt-2">
          <Button type="button" size="lg" onClick={() => onFind(title)}>
            <Search aria-hidden="true" />
            Find in app
          </Button>
        </div>
      </div>
      <div
        data-alive
        className="group/koma relative bg-paper"
        style={{ clipPath: "polygon(8% 0, 100% 0, 100% 100%, 0 100%)" }}
      >
        {image ? <HalftoneImage src={image} /> : null}
      </div>
    </section>
  );
}

/** "today", "tomorrow" or the weekday, in the user's own time zone. */
function airingDayLabel(airingAtMs: number): string {
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(airingAtMs) - midnight(Date.now())) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return new Date(airingAtMs).toLocaleDateString("en", { weekday: "long" });
}

function NextAiringItem({
  show,
  onOpen,
}: {
  show: AiringShow;
  onOpen: (mediaId: number, title: string) => void;
}) {
  const airingAtMs = show.airingAtMs ?? 0;
  return (
    <button
      type="button"
      onClick={() => onOpen(show.mediaId, show.title)}
      data-carousel-item
      className="group flex min-w-0 gap-4 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
    >
      <span className="relative block h-[110px] w-[72px] shrink-0 overflow-hidden bg-muted">
        {show.coverImage ? (
          <InkImage src={show.coverImage} className="oa-zoom h-full w-full object-cover" />
        ) : null}
        <HoverOverlay action="open" compact />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className="font-display text-[22px] leading-tight">
            {new Date(airingAtMs).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          <span className="text-[13px] text-muted-foreground">{airingDayLabel(airingAtMs)}</span>
        </span>
        <strong className="line-clamp-2 font-bold leading-snug transition-colors duration-150 group-hover:text-accent-glow">
          {show.title}
        </strong>
        {show.nextEpisode != null ? (
          <span className="text-[13px] text-muted-foreground">
            Ep. {show.nextEpisode}
            {show.totalEpisodes ? ` of ${show.totalEpisodes}` : ""}
          </span>
        ) : null}
      </span>
    </button>
  );
}

export function WelcomePage() {
  const navigate = useNavigate();
  const { resumeHistoryEntry, disabledProviderDialog } = useResumeHistoryEntry();
  const { recentUploads, recentUploadsLoading } = useWelcomeRecentlyUploaded(RECENT_PAGE_SIZE);
  const continueWatching = useContinueWatching();
  const { watchedFor } = useWatchedEpisodes();
  const popular = usePopularSeason();
  const nextAiring = useNextAiring(NEXT_AIRING_COUNT);
  const { openShow, openError } = useOpenAniListShow();

  const openRecentAnime = useCallback(
    (episode: Episode) => {
      navigate("/watch", { state: { episode } });
    },
    [navigate]
  );

  const findInApp = useCallback(
    (title: string) => {
      navigate({
        pathname: "/search",
        search: `?q=${encodeURIComponent(title)}`,
      });
    },
    [navigate]
  );

  /**
   * Open the series page for a history entry.
   *
   * Two things are passed, and both are required:
   *
   *  - `providerId` in the query string, because that is where the details route
   *    reads it (`show-details-page.tsx`); without it the page reports "No
   *    episodes available".
   *  - `provider` in the route state, because **the id only means something to the
   *    provider that issued it**. History keeps one entry per provider, so an id
   *    saved while AnimeUnity was active is an AnimeUnity id; opening the page
   *    while HiAnime is the configured default makes the details route try that
   *    foreign id on the wrong host, which answers 404 (HiAnime) or 405
   *    (AnimeUnity). Passing the originating provider pins the lookup to the host
   *    that can actually resolve it.
   */
  const openShowPage = useCallback(
    (entry: HistoryEntry) => {
      const providerId = entry.episode.providerId || entry.episode.id;
      if (!providerId) return;
      const params = new URLSearchParams({ providerId });
      navigate(`/show/${encodeURIComponent(providerId)}?${params.toString()}`, {
        state: { provider: entry.provider },
      });
    },
    [navigate]
  );

  const olderEntries = continueWatching.entries.slice(PANEL_COUNT);
  const hasHistory = continueWatching.entries.length > 0;

  return (
    <div className={cn(PAGE_CLASS, "gap-[60px]")}>
      {disabledProviderDialog}

      {continueWatching.loading ? (
        <Skeleton className="h-[440px] w-full" aria-label="Loading" />
      ) : hasHistory ? (
        <ContinuePanels
          entries={continueWatching.entries.slice(0, PANEL_COUNT)}
          onResume={resumeHistoryEntry}
          onOpenShow={openShowPage}
          onRemove={continueWatching.remove}
        />
      ) : popular.shows.length > 0 ? (
        <SeasonPanel show={popular.shows[0]} onFind={findInApp} />
      ) : null}

      {olderEntries.length > 0 ? (
        <Reveal className="flex flex-col gap-[22px]">
          <SectionHeading title="Continue watching" />
          <HorizontalCarousel pageSize={3}>
            {olderEntries.map((entry) => {
              const label = historyEntryLabel(entry);
              const watched = watchedFor(
                showIdCandidates(entry.episode.id, entry.episode.providerId)
              );
              return (
                <EpisodeCard
                  key={entry.id}
                  layout="carousel"
                  thumbnailUrl={entry.episode.thumbnail}
                  episodeIndex={entry.episode.index}
                  title={label}
                  /*
                   * A finished episode gives way to the next one, so "watched" only
                   * shows up here when the source could not say which that is.
                   */
                  watched={watched?.has(entry.episode.index) ?? false}
                  onTitleClick={() => openShowPage(entry)}
                  titleLinkLabel={`Open the series page for ${label}`}
                  onClick={() => resumeHistoryEntry(entry)}
                  totalDurationMs={entry.totalDurationMs}
                  currentDurationMs={entry.currentDurationMs}
                  onRemove={() => continueWatching.remove(entry)}
                  removeLabel={`Remove ${label} from Continue watching`}
                />
              );
            })}
          </HorizontalCarousel>
        </Reveal>
      ) : null}

      <Reveal className="flex flex-col gap-[22px]" data-home-row="recent">
        <SectionHeading title="Recently uploaded" />
        {recentUploadsLoading ? (
          <CoverRowSkeleton label="Loading recently uploaded" />
        ) : recentUploads.length > 0 ? (
          <HorizontalCarousel
            items={recentUploads.map((episode) => {
              // Recent uploads are keyed by the provider slug, which is the same
              // identity history records, so the alias lookup matches directly.
              const watched = watchedFor(showIdCandidates(episode.id, episode.providerId));
              return {
                id: `${episode.id || episode.providerId}-${episode.index}-${episode.mode}`,
                coverUrl: episode.thumbnail,
                title:
                  episode.title.english ??
                  episode.title.romanji ??
                  episode.title.native ??
                  episode.providerId,
                subtitle: `Episode ${episode.index}`,
                action: "play" as const,
                watched: watched?.has(episode.index) ?? false,
                onClick: () => openRecentAnime(episode),
              };
            })}
          />
        ) : (
          <p className="text-muted-foreground">No recent anime found.</p>
        )}
      </Reveal>

      {nextAiring.length > 0 ? (
        <Reveal className="flex flex-col gap-[22px]">
          <SectionHeading
            title="Coming up on your list"
            meta={
              <Link to="/following" className="underline-offset-4 hover:underline">
                Calendar
              </Link>
            }
          />
          {openError ? (
            <p className="text-destructive" role="alert">
              {openError}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-7 xl:grid-cols-4">
            {nextAiring.map((show) => (
              <NextAiringItem key={show.mediaId} show={show} onOpen={openShow} />
            ))}
          </div>
        </Reveal>
      ) : null}

      <Reveal className="flex flex-col gap-[22px]">
        <SectionHeading title="Popular this season" />
        {popular.loading ? (
          <CoverRowSkeleton label="Loading popular shows" />
        ) : popular.error ? (
          <p className="text-destructive" role="alert">
            {popular.error}
          </p>
        ) : (
          <HorizontalCarousel
            items={popular.shows.map((show) => {
              const media = popularMedia(show);
              const title = anilistMediaTitle(media);
              return {
                id: String(show.id ?? title),
                coverUrl: anilistCoverUrl(media),
                title,
                subtitle: show.episodes ? `${show.episodes} episodes` : undefined,
                rating:
                  show.averageScore != null
                    ? Number((show.averageScore / 10).toFixed(1))
                    : undefined,
                onClick: () => findInApp(title),
              };
            })}
          />
        )}
      </Reveal>
    </div>
  );
}
