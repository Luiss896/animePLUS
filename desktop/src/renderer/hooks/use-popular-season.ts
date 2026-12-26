import { useEffect, useState } from "react";

import type { AniListShowDetails } from "@/shared/types";

/** Most popular shows of the current season, from AniList (cached in the main process). */
export function usePopularSeason() {
  const [shows, setShows] = useState<AniListShowDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.anilist
      .getPopularSeason()
      .then((media) => {
        if (!cancelled) setShows(media);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not load seasonal picks");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { shows, loading, error };
}
