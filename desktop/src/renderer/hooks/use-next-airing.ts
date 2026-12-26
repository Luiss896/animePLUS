import { useEffect, useState } from "react";

import type { AiringShow } from "@/shared/upcoming-seasons-types";

/**
 * The next few episodes due from the user's AniList list, soonest first.
 *
 * Reads the same cached result as the Following page but skips the automatic
 * sequel pass that page runs: opening the home page must not write to the list.
 * Stays empty when AniList is not connected or cannot be reached.
 */
export function useNextAiring(limit: number): AiringShow[] {
  const [shows, setShows] = useState<AiringShow[]>([]);

  useEffect(() => {
    let cancelled = false;
    window.anilist
      .getUpcomingSeasons()
      .then((result) => {
        if (cancelled || result.status !== "ok") return;
        const now = Date.now();
        setShows(
          result.airing
            .filter((show) => show.airingAtMs != null && show.airingAtMs > now)
            .sort((a, b) => (a.airingAtMs ?? 0) - (b.airingAtMs ?? 0))
            .slice(0, limit)
        );
      })
      .catch(() => {
        /* optional section: the Following page reports the error properly */
      });
    return () => {
      cancelled = true;
    };
  }, [limit]);

  return shows;
}
