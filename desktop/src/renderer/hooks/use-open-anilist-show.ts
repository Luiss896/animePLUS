import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";

import { resolveProviderForAniListMedia } from "@/renderer/lib/anilist-helpers";

/** Open the AniList page in the browser — the fallback when no source resolves. */
function openOnAniList(mediaId: number) {
  const url = `https://anilist.co/anime/${mediaId}`;
  if (window.urlOpener) {
    void window.urlOpener.openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Open a show's in-app detail page from its AniList media id.
 *
 * `/show/:id` also needs a provider slug or `useShowDetails` bails out without
 * fetching anything, so the slug has to be resolved first — the same two-step
 * `bookmarks-page.tsx` performs, through the same shared resolver, so the pages
 * agree on what counts as a match. If no source can be found the AniList page is
 * opened in the browser instead, so a card is never a dead end.
 */
export function useOpenAniListShow() {
  const navigate = useNavigate();
  const [navigatingId, setNavigatingId] = useState<number | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  const openShow = useCallback(
    (mediaId: number, title: string) => {
      void (async () => {
        setNavigatingId(mediaId);
        setOpenError(null);
        try {
          const resolved = await resolveProviderForAniListMedia({
            id: mediaId,
            title: { userPreferred: title },
          });
          if (!resolved) {
            setOpenError(`No stream source found for "${title}". Opening it on AniList instead.`);
            openOnAniList(mediaId);
            return;
          }
          navigate(`/show/${mediaId}?providerId=${encodeURIComponent(resolved.providerId)}`);
        } catch (err: unknown) {
          setOpenError(err instanceof Error ? err.message : `Could not open "${title}".`);
        } finally {
          setNavigatingId(null);
        }
      })();
    },
    [navigate]
  );

  return { openShow, navigatingId, openError };
}
