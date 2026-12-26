import { Loader2 } from "lucide-react";
import React, { useMemo } from "react";

import { HoverOverlay } from "@/renderer/components/koma/hover-overlay";
import { PAGE_CLASS, PageHeader } from "@/renderer/components/page-header";
import { SectionHeading } from "@/renderer/components/section-heading";
import { Button } from "@/renderer/components/ui/button";
import { Card } from "@/renderer/components/ui/card";
import { useOpenAniListShow } from "@/renderer/hooks/use-open-anilist-show";
import { useUpcomingSeasons } from "@/renderer/hooks/use-upcoming-seasons";
import { cn } from "@/renderer/lib/utils";
import type {
  AiringShow,
  AutoAddResult,
  UpcomingSeason,
  UpcomingSeasonsResult,
} from "@/shared/upcoming-seasons-types";

const SEASON_LABELS: Record<string, string> = {
  WINTER: "Winter",
  SPRING: "Spring",
  SUMMER: "Summer",
  FALL: "Fall",
};

const MONTH_LABELS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/* -------------------------------------------------------------------------- */
/* Formatting                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Render a season/year as a human label.
 *
 * AniList's dates are fuzzy: the year is usually present, the month often, the
 * exact day rarely. So the label degrades from "October 20, 2027" to
 * "October 2027" to "Fall 2027" to "2027" rather than showing blank parts.
 */
function formatPremiere(season: UpcomingSeason): string {
  const { startDate, seasonYear } = season;
  const year = startDate?.year ?? seasonYear;

  if (startDate?.month != null) {
    const month = MONTH_LABELS[startDate.month - 1] ?? null;
    if (month && startDate.day != null) return `${month} ${startDate.day}, ${year}`;
    if (month) return `${month} ${year}`;
  }

  const seasonLabel = season.season ? SEASON_LABELS[season.season] : null;
  if (seasonLabel && year) return `${seasonLabel} ${year}`;
  if (year) return String(year);
  return "Date to be announced";
}

/** Whole months until the premiere, or null when the date is too vague. */
function monthsUntil(season: UpcomingSeason): number | null {
  const year = season.startDate?.year ?? season.seasonYear;
  const month = season.startDate?.month;
  if (year == null || month == null) return null;

  const now = new Date();
  const months = (year - now.getFullYear()) * 12 + (month - (now.getMonth() + 1));
  return months < 0 ? null : months;
}

function relativePremiere(season: UpcomingSeason): string | null {
  const months = monthsUntil(season);
  if (months == null) return null;
  if (months === 0) return "this month";
  if (months === 1) return "next month";
  if (months < 12) return `in ${months} months`;
  const years = Math.floor(months / 12);
  return years === 1 ? "in about a year" : `in about ${years} years`;
}

/** Local clock time of the next episode, e.g. "16:56". */
function formatAiringTime(airingAtMs: number | null): string | null {
  if (airingAtMs == null) return null;
  const date = new Date(airingAtMs);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Human countdown to the next episode.
 *
 * Deliberately coarse: the value is only refreshed when the page loads, so
 * showing minutes would be misleading within a minute of it going stale.
 */
function formatCountdown(timeUntilAiring: number | null): string | null {
  if (timeUntilAiring == null || timeUntilAiring <= 0) return null;
  const hours = timeUntilAiring / 3600;
  if (hours < 1) return "in under an hour";
  if (hours < 24) return `in ${Math.round(hours)}h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "tomorrow" : `in ${days} days`;
}

/* -------------------------------------------------------------------------- */
/* Items                                                                      */
/* -------------------------------------------------------------------------- */

interface ShowItemProps {
  title: string;
  coverImage: string | null;
  /** Leading line in the title face: a clock time or a premiere date. */
  lead: string;
  /** Lead of an exact time is set larger than one of a vague date. */
  large?: boolean;
  detail?: string | null;
  note?: string | null;
  loading: boolean;
  onOpen: () => void;
}

/** One show of the schedule. Opens the in-app series page. */
function ShowItem({
  title,
  coverImage,
  lead,
  large = false,
  detail,
  note,
  loading,
  onOpen,
}: ShowItemProps) {
  return (
    <button
      type="button"
      aria-label={`Open ${title}`}
      aria-busy={loading ? true : undefined}
      onClick={() => {
        if (!loading) onOpen();
      }}
      className={cn(
        "group flex min-w-0 gap-[18px] rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background",
        loading && "cursor-progress opacity-60"
      )}
    >
      <span className="relative block h-32 w-[84px] shrink-0 overflow-hidden bg-muted">
        {coverImage ? (
          <img
            src={coverImage}
            alt=""
            draggable={false}
            loading="lazy"
            className="oa-zoom h-full w-full object-cover"
          />
        ) : null}
        <HoverOverlay action="open" compact />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className={cn("font-display leading-[1.15]", large ? "text-[28px]" : "text-xl")}>
          {lead}
        </span>
        <strong className="line-clamp-2 text-base font-bold leading-snug transition-colors duration-150 group-hover:text-accent-glow">
          {title}
        </strong>
        {detail ? <span className="text-sm text-muted-foreground">{detail}</span> : null}
        {note ? <span className="text-sm text-accent-glow">{note}</span> : null}
      </span>
    </button>
  );
}

function airingDetail(show: AiringShow): string {
  if (show.nextEpisode == null) return "Next episode to be announced";
  const episode = `Episode ${show.nextEpisode}${show.totalEpisodes ? ` of ${show.totalEpisodes}` : ""}`;
  if (show.isOnList === false) return `${episode}, new season`;
  if (!show.isBeingWatched) return `${episode}, not started yet`;
  return episode;
}

/* -------------------------------------------------------------------------- */
/* Sections                                                                   */
/* -------------------------------------------------------------------------- */

type AiringDay = {
  key: number;
  label: string;
  date: string;
  shows: AiringShow[];
};

/**
 * Group airing shows by the local calendar day of their next episode, soonest first.
 *
 * By date rather than by weekday: a show that airs again in exactly a week shares
 * today's weekday, and used to be listed under "Today".
 */
function groupAiringByDay(shows: AiringShow[]): AiringDay[] {
  const today = new Date().setHours(0, 0, 0, 0);
  const byDay = new Map<number, AiringShow[]>();

  for (const show of shows) {
    if (show.airingAtMs == null) continue;
    // An episode that has just aired still belongs to the day it aired on.
    const day = new Date(show.airingAtMs).setHours(0, 0, 0, 0);
    byDay.set(day, [...(byDay.get(day) ?? []), show]);
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, dayShows]) => {
      const date = new Date(day);
      // Rounded, because a day that changes the clocks is not 24 hours long.
      const daysAway = Math.round((day - today) / 86_400_000);
      return {
        key: day,
        label:
          daysAway === 0 ? "Today" : daysAway === 1 ? "Tomorrow" : WEEKDAY_NAMES[date.getDay()],
        date: `${date.getDate()} ${MONTH_LABELS[date.getMonth()]}`,
        shows: dayShows.sort((a, b) => (a.airingAtMs ?? 0) - (b.airingAtMs ?? 0)),
      };
    });
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export function FollowingPage() {
  const { result, loading, refresh, autoAdd } = useUpcomingSeasons();
  const { openShow, navigatingId, openError } = useOpenAniListShow();

  return (
    <div className={cn(PAGE_CLASS, "gap-[34px]")}>
      <PageHeader
        title="Following"
        description="What is airing and what is coming next, from your AniList list."
        action={
          <Button type="button" variant="outline" onClick={refresh} disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : null}
            Refresh
          </Button>
        }
      />

      {openError ? (
        <p className="text-destructive" role="alert">
          {openError}
        </p>
      ) : null}

      {loading && !result ? (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking your list…
        </div>
      ) : (
        <>
          <AutoAddNotice autoAdd={autoAdd} />
          <FollowingContent
            result={result}
            onOpen={openShow}
            navigatingId={navigatingId}
            onRefresh={refresh}
          />
        </>
      )}
    </div>
  );
}

/**
 * Reports the outcome of an automatic sequel-tracking pass.
 *
 * Rendered only when the feature is on and it actually did something, so it
 * never becomes permanent chrome for users who leave the setting off.
 */
function AutoAddNotice({ autoAdd }: { autoAdd: AutoAddResult | null }) {
  if (!autoAdd || !autoAdd.enabled) return null;
  if (autoAdd.added.length === 0 && !autoAdd.error) return null;

  return (
    <div className="flex items-start gap-3.5">
      <span aria-hidden="true" className="oa-mark mt-0.5 shrink-0" />
      <div className="flex min-w-0 flex-col gap-1.5">
        <p>
          {autoAdd.added.length === 0
            ? "Automatic season tracking could not run."
            : autoAdd.added.length === 1
              ? "Added 1 new season to your AniList list as Planning."
              : `Added ${autoAdd.added.length} new seasons to your AniList list as Planning.`}
        </p>

        {autoAdd.added.length > 0 ? (
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {autoAdd.added.slice(0, 5).map((item) => (
              <li key={item.mediaId} className="truncate">
                {item.title}, from {item.fromTitle}
              </li>
            ))}
            {autoAdd.added.length > 5 ? <li>and {autoAdd.added.length - 5} more…</li> : null}
          </ul>
        ) : null}

        {autoAdd.truncated ? (
          <p className="text-sm text-muted-foreground">
            More sequels were found than the per-run limit allows; the rest will be added next time.
          </p>
        ) : null}

        {autoAdd.error ? <p className="text-sm text-destructive">{autoAdd.error}</p> : null}
      </div>
    </div>
  );
}

function FollowingContent({
  result,
  onOpen,
  navigatingId,
  onRefresh,
}: {
  result: UpcomingSeasonsResult | null;
  onOpen: (mediaId: number, title: string) => void;
  navigatingId: number | null;
  onRefresh: () => void;
}) {
  const groups = useMemo(
    () => (result?.status === "ok" ? groupAiringByDay(result.airing) : []),
    [result]
  );

  if (!result) return null;

  if (result.status !== "ok") {
    return <StateMessage result={result} onRefresh={onRefresh} />;
  }

  const hasAiring = result.airing.length > 0;
  const hasUpcoming = result.seasons.length > 0;

  return (
    <div className="flex flex-col gap-[60px]">
      {hasAiring ? (
        <section aria-label="Airing now" className="flex flex-col gap-[34px]">
          {groups.map((group) => (
            <div
              key={group.key}
              className="grid gap-x-6 gap-y-5 border-t border-border pt-[26px] lg:grid-cols-[190px_minmax(0,1fr)]"
            >
              <div>
                <h2 className="font-display text-2xl leading-tight">{group.label}</h2>
                <span className="text-sm text-muted-foreground">{group.date}</span>
              </div>
              <div className="grid grid-cols-2 gap-8">
                {group.shows.map((show) => (
                  <ShowItem
                    key={show.mediaId}
                    title={show.title}
                    coverImage={show.coverImage}
                    lead={formatAiringTime(show.airingAtMs) ?? "To be announced"}
                    large
                    detail={airingDetail(show)}
                    note={formatCountdown(show.timeUntilAiring)}
                    loading={navigatingId === show.mediaId}
                    onOpen={() => onOpen(show.mediaId, show.title)}
                  />
                ))}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {hasUpcoming ? (
        <section className="flex flex-col gap-[26px]">
          <SectionHeading title="Upcoming seasons" />
          <div className="grid grid-cols-2 gap-8 xl:grid-cols-3">
            {result.seasons.map((season) => (
              <ShowItem
                key={season.mediaId}
                title={season.title}
                coverImage={season.coverImage}
                lead={formatPremiere(season)}
                detail={`After ${season.source.title}`}
                note={relativePremiere(season)}
                loading={navigatingId === season.mediaId}
                onOpen={() => onOpen(season.mediaId, season.title)}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function StateMessage({
  result,
  onRefresh,
}: {
  result: Exclude<UpcomingSeasonsResult, { status: "ok" }>;
  onRefresh: () => void;
}) {
  // A switch narrows the union properly; an object literal keyed by status
  // would not, which is why the copy is built here.
  let title: string;
  let description: string;

  switch (result.status) {
    case "not-connected":
      title = "Connect AniList to use this page";
      description =
        "Following reads the anime on your AniList list to show what is airing and what is coming next. Connect your account in Settings.";
      break;
    case "empty":
      title = "Nothing airing or announced";
      description =
        "No show on your list has a scheduled episode or an announced future season yet. This updates as schedules are published.";
      break;
    case "rate-limited":
      title = "AniList is rate limiting requests";
      description = `Too many requests were made. Try again in about ${result.retryAfterSeconds} seconds.`;
      break;
    case "error":
      title = "Could not load your list";
      description = result.message;
      break;
  }

  return (
    <Card className="flex max-w-xl flex-col items-start gap-5 border-t border-border pt-[26px]">
      <div className="flex flex-col gap-1.5">
        <h2 className="font-display text-2xl leading-tight">{title}</h2>
        <p className="text-muted-foreground">{description}</p>
      </div>
      {result.status !== "not-connected" ? (
        <Button type="button" variant="outline" onClick={onRefresh}>
          {result.status === "empty" ? "Check again" : "Retry"}
        </Button>
      ) : null}
    </Card>
  );
}
