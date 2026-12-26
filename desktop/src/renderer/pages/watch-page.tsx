import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { DisabledStreamProviderDialog } from "@/renderer/components/disabled-stream-provider-dialog";
import type { PlayerSubtitleTrack } from "@/renderer/components/player/videojs-react-player";
import {
  WatchEpisodeSidebar,
  buildWatchSidebarEpisodes,
} from "@/renderer/components/player/watch-episode-sidebar";
import { WatchVideoPlayerShell } from "@/renderer/components/player/watch-video-player-shell";
import { Button } from "@/renderer/components/ui/button";
import { PartyStatusBar } from "@/renderer/components/watch-party/party-status-bar";
import { useWatchParty } from "@/renderer/features/watch-party/party-provider";
import { useGoBack } from "@/renderer/hooks/use-go-back";
import { showIdCandidates, useWatchedEpisodes } from "@/renderer/hooks/use-watched-episodes";
import {
  DEFAULT_STREAM_PROVIDER,
  STREAM_PROVIDER_LABELS,
  type StreamProviderName,
  getEnabledStreamProviders,
  isHistoryProviderDisabled,
} from "@/shared/stream-providers";
import type {
  AniListMediaListStatus,
  Episode,
  HistoryEntry,
  ShowSearchResult,
} from "@/shared/types";
import { isHlsPlaylistUrl } from "@/shared/utils/hls-url";
import { type PartyShow } from "@/shared/watch-party/protocol";

import { type RichShowDetails, useShowDetails } from "../hooks/use-show-details";
import {
  type ShowMatchQuery,
  buildShowSearchQueries,
  isDecisiveShowMatch,
  pickBestShowMatch,
  scoreShowCandidate,
} from "../lib/show-matching";

/** How many automatic reconnects after a playback error before showing the manual overlay. */
const MAX_AUTO_RECONNECT = 5;

const HISTORY_SAVE_INTERVAL_MS = 30_000;

/**
 * Score at which a cross-host match is trusted without trying more title
 * spellings. 600 is reached by an exact title match that also agrees on the
 * season (400 + 150, plus the episode-count bonus).
 */
const CONFIDENT_MATCH_SCORE = 600;

/** Cross-host searches are cached: switching hosts twice must not re-query. */
const SEARCH_CACHE_TTL_MS = 5 * 60_000;

/** Fidelity target. Mirrors PREFERRED_HLS_HEIGHT in shared/utils/hls-master.ts. */
const TARGET_HEIGHT = 1080;

const IS_DEV = process.env.NODE_ENV !== "production";
const ENABLE_HLS_SERVER_TRANSCODE = true;

/**
 * Explain, in one line, why the stream is not running at the fidelity target.
 * Returns null when the ladder genuinely offers 1080p (or when the provider
 * does not report a ladder at all and the proxy could not probe one).
 */
function buildQualityWarning(
  qualities: Array<{ id: string; label: string; height?: number; bandwidth?: number }>,
  snapshot: { maxHeight: number | null; meetsPreferred: boolean } | null
): string | null {
  const declaredHeights = qualities
    .map((q) => q.height)
    .filter((h): h is number => typeof h === "number" && h > 0);
  const best =
    declaredHeights.length > 0 ? Math.max(...declaredHeights) : (snapshot?.maxHeight ?? null);
  const meetsTarget = snapshot?.meetsPreferred ?? declaredHeights.some((h) => h >= TARGET_HEIGHT);

  if (meetsTarget) return null;

  if (best == null) {
    // No ladder at all: single-rendition source. Resolution is whatever the CDN
    // hands us, so we cannot promise 1080p even if it happens to be 1080p.
    return "1080p not offered by this provider for this episode — playing the single available rendition";
  }
  return `1080p not available for this episode — highest offered is ${best}p`;
}

function logPlaybackFailure(event: string, meta?: Record<string, unknown>): void {
  if (!IS_DEV) return;
  const suffix = meta ? ` ${JSON.stringify(meta)}` : "";
  console.error(`[watch-playback] ${event}${suffix}`);
}

/** Same channel as `logPlaybackFailure`, for events that are not failures. */
function logPlaybackInfo(event: string, meta?: Record<string, unknown>): void {
  if (!IS_DEV) return;
  const suffix = meta ? ` ${JSON.stringify(meta)}` : "";
  console.info(`[watch-playback] ${event}${suffix}`);
}

function shouldUseServerTranscode(streamUrl: string): boolean {
  if (!ENABLE_HLS_SERVER_TRANSCODE) return false;
  return isHlsPlaylistUrl(streamUrl);
}

function subtitleLangCode(label: string): string {
  const paren = /\(([A-Za-z]{2,3})\)\s*$/.exec(label);
  if (paren?.[1]) return paren[1].toLowerCase();
  if (/english/i.test(label)) return "en";
  if (/arabic/i.test(label)) return "ar";
  if (/french/i.test(label)) return "fr";
  if (/german/i.test(label)) return "de";
  if (/italian/i.test(label)) return "it";
  if (/spanish|castilian/i.test(label)) return "es";
  if (/portuguese/i.test(label)) return "pt";
  if (/russian/i.test(label)) return "ru";
  if (/polish/i.test(label)) return "pl";
  return "und";
}

function proxySubtitleTracks(
  base: string,
  referer: string,
  subtitles: Array<{ url: string; language: string; format: string; default?: boolean }> | undefined
): PlayerSubtitleTrack[] {
  if (!subtitles?.length) return [];
  return subtitles.map((track) => ({
    src: `${base}/stream?url=${encodeURIComponent(track.url)}&referer=${encodeURIComponent(referer)}`,
    label: track.language,
    srclang: subtitleLangCode(track.language),
    default: track.default === true,
  }));
}

function buildWatchHistoryEntry(
  episode: Episode,
  ep: string,
  provider: HistoryEntry["provider"],
  showDetails: RichShowDetails | null,
  mode: Episode["mode"]
): HistoryEntry {
  const index = Number(ep);
  const richList = showDetails?.episodes[mode] ?? [];
  const rich = richList.find((e) => e.index === index);
  const thumb =
    rich?.thumbnail ?? showDetails?.coverImage ?? showDetails?.bannerImage ?? episode.thumbnail;

  return {
    id: `${provider}:${episode.id || episode.providerId}-${ep}`,
    provider,
    episode: {
      ...episode,
      index,
      title: {
        english: showDetails?.title.english ?? episode.title.english,
        romanji: showDetails?.title.romaji ?? episode.title.romanji,
        native: showDetails?.title.native ?? episode.title.native,
      },
      /*
       * `title` carries the *show* name here (the rich episode title is not
       * available at this point), so the series name is also recorded explicitly.
       * Continuation cards need both: which show, and which episode of it.
       */
      showName:
        showDetails?.title.english ??
        showDetails?.title.romaji ??
        showDetails?.title.native ??
        episode.showName,
      thumbnail: thumb,
      mode,
    },
    currentDurationMs: 0,
    totalDurationMs: 0,
    timestamp: Date.now(),
  };
}

interface WatchState {
  episode: Episode;
  /** Saved position from Continue watching (ms). */
  resumeFromMs?: number;
  /** Optional stream provider override for this watch session only. */
  providerOverride?: HistoryEntry["provider"];
  /** Set when a watch party opened this episode: which one of the room's it is. */
  partyShowSeq?: number;
}

/**
 * Does this provider id look like it was produced by that provider?
 *
 * Provider ids are not portable, and the two active native providers use
 * different, non-overlapping shapes:
 *
 *  - AnimeUnity: `{numericId}-{slug}` — a **leading** numeric segment.
 *  - HiAnime:   a bare slug whose catalog id is the **trailing** number
 *               (`steinsgate-872`), or a bare slug with no number at all.
 *
 * So a leading numeric segment identifies an AnimeUnity id, and its absence is
 * what HiAnime expects. This is a shape check rather than a record of which host
 * wrote the entry, because the route only carries the id, not its origin —
 * `Episode` has no `provider` field. It is deliberately conservative: anything
 * ambiguous is treated as belonging to the provider, so the lookup only happens
 * when the mismatch is unambiguous.
 */
function providerIdBelongsToProvider(providerId: string, provider: string): boolean {
  const looksAnimeUnity = /^\d+-/.test(providerId.trim());
  if (provider === "animeunity") return looksAnimeUnity;
  if (provider === "hianime") return !looksAnimeUnity;
  // Unknown host: assume the id is valid for it rather than forcing a re-search.
  return true;
}

export function WatchPage() {
  const location = useLocation();
  const goBack = useGoBack();
  const navigate = useNavigate();
  const state = location.state as WatchState | null;
  const resumeFromMs = state?.resumeFromMs;
  const historyProviderOverride = state?.providerOverride;
  const disabledHistoryProvider =
    historyProviderOverride && isHistoryProviderDisabled(historyProviderOverride)
      ? historyProviderOverride
      : null;

  /**
   * The host currently in use. Seeded from the history entry, then owned by this
   * page so the user can change host mid-episode without navigating away — the
   * point being to fall back to a source that carries Italian subtitles.
   */
  const [streamProviderOverride, setStreamProviderOverride] = useState<
    HistoryEntry["provider"] | undefined
  >(() => historyProviderOverride);

  /**
   * The show's id **on the current host**.
   *
   * Provider ids are host-specific (HiAnime uses a slug, AnimeUnity uses
   * `{id}-{slug}`), so they cannot be carried across a host switch. This is
   * re-resolved against the new host before the stream is reloaded.
   */
  const [resolvedProviderId, setResolvedProviderId] = useState<string | null>(
    () => state?.episode?.providerId ?? null
  );
  /** Host switch in flight: the UI disables the picker and shows progress. */
  const [switchingProvider, setSwitchingProvider] = useState(false);

  /**
   * Whether the current source is HLS.
   *
   * Kept in state because the player needs it as a prop: some hosts serve HLS
   * from extensionless paths, which the URL-based detection cannot see.
   */
  const [streamIsHls, setStreamIsHls] = useState(false);

  /**
   * Mirrors of the two host values above.
   *
   * `loadStream` reads these instead of closing over the state, so its identity
   * stays stable: otherwise every host or provider-id change would recreate the
   * callback, re-run the resume effect and reload the episode twice.
   */
  const resolvedProviderIdRef = useRef(resolvedProviderId);
  resolvedProviderIdRef.current = resolvedProviderId;
  const streamProviderOverrideRef = useRef(streamProviderOverride);
  streamProviderOverrideRef.current = streamProviderOverride;
  /**
   * Host that actually answered for `episode.providerId` (see `useShowDetails`)
   * and the host the last stream request was sent to.
   *
   * Provider ids are host-specific while the host setting is global, so the two
   * can disagree — a list fetched before the setting changed, a show page left
   * open across the switch. The id is authoritative: whichever host resolved it
   * is the host that can stream it. Sending it to the other one is what produced
   * "AnimeUnity request failed (500)" and a dead player.
   */
  const showProviderRef = useRef<HistoryEntry["provider"] | null>(null);
  const lastLoadProviderRef = useRef<HistoryEntry["provider"] | null>(null);
  const activeProviderNameRef = useRef<StreamProviderName | null>(null);

  /** Hosts offered in the player's Host menu. */
  const availableHosts = useMemo(
    () =>
      getEnabledStreamProviders().map((name) => ({
        id: name,
        label: STREAM_PROVIDER_LABELS[name],
      })),
    []
  );

  /**
   * The globally configured host. Only needed to label the picker when this
   * session has no explicit override; a session override always wins.
   */
  const [activeProviderName, setActiveProviderName] = useState<StreamProviderName | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        setActiveProviderName(await window.streamProvider.getActiveProvider());
      } catch {
        /* the picker simply falls back to a generic label */
      }
    })();
  }, []);
  activeProviderNameRef.current = activeProviderName;

  const currentHostName = streamProviderOverride ?? activeProviderName ?? DEFAULT_STREAM_PROVIDER;

  const [playUrl, setPlayUrl] = useState<string>("");
  /** Bumps when a new stream URL is ready so the <video> remounts (retry after errors). */
  const [streamRevision, setStreamRevision] = useState(0);
  const [subtitleTracks, setSubtitleTracks] = useState<PlayerSubtitleTrack[]>([]);
  const [streamQualities, setStreamQualities] = useState<
    Array<{ id: string; label: string; height?: number; bandwidth?: number }>
  >([]);
  const [selectedQuality, setSelectedQuality] = useState<string | null>(null);
  const [qualityWarning, setQualityWarning] = useState<string | null>(null);
  const streamQualitiesRef = useRef(streamQualities);
  streamQualitiesRef.current = streamQualities;
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [loadingEpisode, setLoadingEpisode] = useState(false);
  const [transcodeProgress, setTranscodeProgress] = useState<{
    active: boolean;
    progressPercent: number | null;
    message: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const episode = state?.episode;

  const {
    details: showDetails,
    episodesByMode,
    loading: showLoading,
    error: showError,
    provider: showProvider,
  } = useShowDetails(
    disabledHistoryProvider ? undefined : episode?.id,
    disabledHistoryProvider ? undefined : (resolvedProviderId ?? undefined),
    disabledHistoryProvider ? undefined : streamProviderOverride
  );
  showProviderRef.current = showProvider ?? null;

  const [currentEpisode, setCurrentEpisode] = useState<number>(() => episode?.index ?? 1);
  const [playbackMode, setPlaybackMode] = useState<Episode["mode"]>(() => episode?.mode ?? "sub");
  const playbackModeRef = useRef(playbackMode);
  playbackModeRef.current = playbackMode;

  /*
   * Watched episodes for the show being played. Any of the ids this page knows
   * may be the one history recorded, so all of them are offered; `null` means the
   * history has not been read yet and must not be shown as "nothing watched".
   */
  const { watchedFor } = useWatchedEpisodes();
  const watchedEpisodes = watchedFor(
    showIdCandidates(
      episode?.id,
      episode?.providerId,
      resolvedProviderId,
      showDetails?.id,
      showDetails?.anilistMediaId
    )
  );

  const sidebarEpisodes = useMemo(
    () =>
      buildWatchSidebarEpisodes(
        showDetails,
        episodesByMode,
        episode?.thumbnail ?? showDetails?.coverImage ?? showDetails?.bannerImage,
        watchedEpisodes
      ),
    [showDetails, episodesByMode, episode?.thumbnail, watchedEpisodes]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const { session: party, publishShow } = useWatchParty();
  const [partyDriftMs, setPartyDriftMs] = useState<number | null>(null);
  const isPartyEpisode =
    party.role === "host" || (party.role === "guest" && state?.partyShowSeq === party.showSeq);

  /**
   * The provider id the series page can actually resolve.
   *
   * `showDetails.providerId` is authoritative (the id the
   * provider itself answered with); every other source can carry an AniList media
   * id, and a bare integer is not a provider id — navigating with one produced
   * `hianime.at/watch/134131` → 404, so those are rejected rather than sent.
   */
  const showPageProviderId = useMemo(() => {
    const clean = (value?: string | null): string =>
      typeof value === "string" ? value.trim() : "";
    const fromDetails = clean(showDetails?.providerId);
    if (fromDetails) return fromDetails;
    return (
      [clean(resolvedProviderIdRef.current), clean(episode?.providerId), clean(episode?.id)].find(
        (value) => value && !/^\d+$/.test(value)
      ) ?? null
    );
  }, [showDetails?.providerId, episode?.providerId, episode?.id]);

  /**
   * What is really playing, recorded when the stream loads. The page's other state
   * can be ahead of it (an episode just clicked) or behind it (details still loading),
   * and a guest needs the provider and the id that did work.
   */
  const [loadedStream, setLoadedStream] = useState<Pick<
    PartyShow,
    "provider" | "providerId" | "episodeIndex" | "mode"
  > | null>(null);
  const partyTitle =
    showDetails?.title.english ??
    showDetails?.title.romaji ??
    showDetails?.title.native ??
    episode?.showName ??
    episode?.title.english ??
    "";
  const partyMediaId = showDetails?.anilistMediaId ?? null;
  useEffect(() => {
    if (party.role !== "host" || !loadedStream) return;
    publishShow({ ...loadedStream, title: partyTitle, anilistMediaId: partyMediaId });
  }, [party.role, loadedStream, partyTitle, partyMediaId, publishShow]);

  const lastHistoryEntryRef = useRef<HistoryEntry | null>(null);
  /** Upstream stream URL currently being transcoded (for cancel-on-exit). */
  const activeTranscodeUrlRef = useRef<string | null>(null);
  const activeTranscodeVariantRef = useRef<string | null>(null);
  const activeStreamRef = useRef<{ url: string; referer: string } | null>(null);
  /** Seconds to seek to after the next successful load (set before reload). */
  const resumeAfterLoadRef = useRef<number | null>(null);
  /** Last known position when playback failed (for manual retry after overlay). */
  const lastPlaybackTimeRef = useRef<number | null>(null);
  const autoReconnectAttemptRef = useRef(0);
  /**
   * Where the viewer is, in seconds. A stream that fails before it starts still says
   * 0:00, so the position it was meant to resume from counts until it is applied.
   */
  const getPlaybackPosition = useCallback((): number => {
    const played = videoRef.current?.currentTime ?? 0;
    return played > 0 ? played : (resumeAfterLoadRef.current ?? 0);
  }, []);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Stream revision when load succeeded; in-memory entry is enriched after show details load. */
  const deferredHistoryUpsertRef = useRef<{ revision: number; ep: string } | null>(null);
  const activeLoadTokenRef = useRef(0);
  /**
   * Placeholder only: this is unconditionally reassigned from the real active
   * provider before the first history entry is built (see loadStream), so the
   * seed value is never observable.
   */
  const historyProviderRef = useRef<HistoryEntry["provider"]>(DEFAULT_STREAM_PROVIDER);
  const anilistListRef = useRef<{
    mediaId: number;
    listEntryId?: number | null;
    currentStatus?: AniListMediaListStatus | null;
    totalEpisodes?: number;
  } | null>(null);
  const anilistSyncedEpisodeRef = useRef<number | null>(null);
  const incognitoRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void window.privacy.getIncognito().then((enabled) => {
      if (!cancelled) {
        incognitoRef.current = enabled;
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const clearReconnectTimeout = useCallback(() => {
    if (reconnectTimeoutRef.current != null) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
  }, []);

  const syncAniListProgress = useCallback(
    async (episodeNumber: number, episodeCompleted = false) => {
      if (incognitoRef.current) return;
      const ctx = anilistListRef.current;
      if (!ctx) return;
      if (!episodeCompleted && anilistSyncedEpisodeRef.current === episodeNumber) return;

      try {
        const status = await window.anilist.getStatus();
        if (!status.connected) return;

        const entry = await window.anilist.syncWatchProgress({
          mediaId: ctx.mediaId,
          episodeNumber,
          totalEpisodes: ctx.totalEpisodes,
          currentStatus: ctx.currentStatus,
          listEntryId: ctx.listEntryId,
          episodeCompleted,
        });
        if (entry) {
          anilistListRef.current = {
            ...ctx,
            listEntryId: entry.id,
            currentStatus: entry.status,
          };
        }
        if (!episodeCompleted) {
          anilistSyncedEpisodeRef.current = episodeNumber;
        }
      } catch {
        // best-effort
      }
    },
    []
  );

  const syncHistoryProgress = useCallback(async (opts?: { sync?: boolean }) => {
    if (incognitoRef.current) return;
    const base = lastHistoryEntryRef.current;
    const video = videoRef.current;
    if (!base || !video) return;
    const currentMs = Math.max(0, Math.floor(video.currentTime * 1000));
    let totalMs = base.totalDurationMs;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      totalMs = Math.floor(video.duration * 1000);
    }
    const next: HistoryEntry = {
      ...base,
      currentDurationMs: currentMs,
      totalDurationMs: totalMs,
      timestamp: Date.now(),
    };
    lastHistoryEntryRef.current = next;
    try {
      if (opts?.sync) {
        window.recentlyWatched.upsertSync(next);
        return;
      }
      await window.recentlyWatched.upsert(next);
    } catch {
      // best-effort
    }
  }, []);

  const applyResumeIfNeeded = useCallback((video: HTMLVideoElement) => {
    const resume = resumeAfterLoadRef.current;
    if (resume == null || resume <= 0 || Number.isNaN(resume)) return;
    resumeAfterLoadRef.current = null;
    const dur = video.duration;
    let target = resume;
    if (Number.isFinite(dur) && dur > 0) {
      target = Math.min(resume, Math.max(0, dur - 0.25));
    }
    video.currentTime = Math.max(0, target);
  }, []);

  const handleVideoPlaying = useCallback(() => {
    autoReconnectAttemptRef.current = 0;
  }, []);

  const handleVideoPause = useCallback(() => {
    void syncHistoryProgress();
  }, [syncHistoryProgress]);

  const handleVideoEnded = useCallback(() => {
    void syncHistoryProgress();
    void syncAniListProgress(currentEpisode, true);
  }, [syncHistoryProgress, syncAniListProgress, currentEpisode]);

  const handleVideoLoadedMetadata = useCallback<React.ReactEventHandler<HTMLVideoElement>>(
    (e) => {
      applyResumeIfNeeded(e.currentTarget);
      void syncHistoryProgress();
      // Metadata only arrives after the player fetched the playlist, so the
      // proxy has now seen the real ladder and its snapshot is finally about
      // *this* stream. Refine the warning with the measured truth.
      void (async () => {
        try {
          const snapshot = await window.streamProvider.getLastQualitySnapshot();
          setQualityWarning(buildQualityWarning(streamQualitiesRef.current, snapshot));
        } catch {
          // best-effort
        }
      })();
    },
    [applyResumeIfNeeded, syncHistoryProgress]
  );

  const loadStream = useCallback(
    async (
      ep: string,
      opts?: {
        resumeFrom?: number | null;
        mode?: Episode["mode"];
        /**
         * Host selection for this load. Passed explicitly on a host switch
         * because state updates are asynchronous: reading the refs right after
         * `setState` would still see the previous host.
         */
        providerId?: string;
        provider?: HistoryEntry["provider"];
      }
    ) => {
      const targetProviderId = opts?.providerId ?? resolvedProviderIdRef.current;
      /*
       * Precedence: an explicit choice for this session (Host menu, route history
       * override) > the host that actually resolved this provider id > the
       * configured host. The middle step is what stops a host switch from being
       * undone by a stale setting.
       */
      const targetProvider =
        opts?.provider ??
        streamProviderOverrideRef.current ??
        showProviderRef.current ??
        activeProviderNameRef.current ??
        undefined;
      if (!targetProviderId || !ep) return;
      lastLoadProviderRef.current = targetProvider ?? null;
      const mode = opts?.mode ?? playbackModeRef.current;
      playbackModeRef.current = mode;
      setPlaybackMode(mode);
      activeLoadTokenRef.current += 1;
      const loadToken = activeLoadTokenRef.current;
      setCurrentEpisode(Number(ep));
      setPlayUrl("");
      lastHistoryEntryRef.current = null;
      clearReconnectTimeout();
      if (opts?.resumeFrom != null && opts.resumeFrom > 0) {
        resumeAfterLoadRef.current = opts.resumeFrom;
      } else {
        resumeAfterLoadRef.current = null;
      }
      setLoadingEpisode(true);
      setTranscodeProgress(null);
      setError(null);
      setPlaybackError(null);
      setSubtitleTracks([]);
      setStreamQualities([]);
      setSelectedQuality(null);
      activeStreamRef.current = null;
      const previousTranscodeUrl = activeTranscodeUrlRef.current;
      const previousTranscodeVariant = activeTranscodeVariantRef.current;
      if (previousTranscodeUrl) {
        activeTranscodeUrlRef.current = null;
        activeTranscodeVariantRef.current = null;
        void window.streamProvider.cancelTranscodedStream(
          previousTranscodeUrl,
          previousTranscodeVariant
        );
      }
      try {
        const {
          url,
          referer,
          subtitles,
          qualities,
          selectedQuality: defaultQuality,
          anilistMediaId,
          isHlsMaster: streamIsHlsMaster,
        } = await window.streamProvider.getStreamUrl(
          episode.id,
          targetProviderId,
          ep,
          mode,
          targetProvider
        );
        // Another episode was picked meanwhile: its subtitles, qualities and AniList
        // entry must not be replaced by the ones of this one.
        if (activeLoadTokenRef.current !== loadToken) return;
        if (anilistMediaId != null && Number.isInteger(anilistMediaId) && anilistMediaId > 0) {
          const prev = anilistListRef.current;
          if (prev?.mediaId !== anilistMediaId) {
            anilistListRef.current = { mediaId: anilistMediaId };
          }
        }
        const provider = targetProvider ?? (await window.streamProvider.getActiveProvider());
        const base = await window.streamProvider.getStreamProxyBaseUrl();
        if (activeLoadTokenRef.current !== loadToken) return;
        historyProviderRef.current = provider;
        setSubtitleTracks(proxySubtitleTracks(base, referer, subtitles));
        const qualityOptions = qualities ?? [];
        const variant =
          (defaultQuality && qualityOptions.some((q) => q.id === defaultQuality)
            ? defaultQuality
            : qualityOptions[0]?.id) ?? null;
        setStreamQualities(qualityOptions);
        setSelectedQuality(variant);

        // Seed the warning from the ladder the provider itself reported. The
        // proxy snapshot cannot be trusted yet: it only updates once the player
        // actually requests the manifest, so reading it here would describe the
        // *previous* episode (or nothing at all on first play).
        setQualityWarning(buildQualityWarning(qualityOptions, null));
        activeStreamRef.current = { url, referer };
        const shouldTranscode = shouldUseServerTranscode(url);
        if (shouldTranscode) {
          activeTranscodeUrlRef.current = url;
          activeTranscodeVariantRef.current = variant;
          setTranscodeProgress({
            active: true,
            progressPercent: 0,
            message: "Connecting to stream...",
          });

          let stopPolling = false;
          const pollProgress = async () => {
            try {
              const next = await window.streamProvider.getTranscodeProgress(url, variant);
              if (stopPolling || activeLoadTokenRef.current !== loadToken) return;
              setTranscodeProgress({
                active: next.state === "running" || next.state === "idle",
                progressPercent: next.progressPercent,
                message: next.message || "Transcoding video...",
              });
            } catch {
              // best-effort
            }
          };

          await pollProgress();
          const progressInterval = setInterval(() => {
            void pollProgress();
          }, 500);
          try {
            await window.streamProvider.prepareTranscodedStream(url, referer, variant);
          } finally {
            stopPolling = true;
            clearInterval(progressInterval);
          }
          if (activeLoadTokenRef.current !== loadToken) {
            if (activeTranscodeUrlRef.current === url) {
              activeTranscodeUrlRef.current = null;
              activeTranscodeVariantRef.current = null;
              void window.streamProvider.cancelTranscodedStream(url, variant);
            }
            return;
          }
          setTranscodeProgress({
            active: false,
            progressPercent: 100,
            message: "Ready to play",
          });
        }

        const variantQuery =
          variant && variant.trim() ? `&variant=${encodeURIComponent(variant.trim())}` : "";
        // Providers such as AnimeUnity serve HLS from extensionless paths, so
        // the suffix check alone would route them to the plain passthrough URL
        // and the player would never treat the stream as HLS.
        const isHlsStream = streamIsHlsMaster === true || isHlsPlaylistUrl(url);
        setStreamIsHls(isHlsStream);
        const urlWithProxy = shouldTranscode
          ? `${base}/transcode/playlist.m3u8?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}${variantQuery}`
          : isHlsStream
            ? `${base}/stream/playlist.m3u8?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}${variantQuery}`
            : `${base}/stream?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}`;
        if (activeLoadTokenRef.current !== loadToken) return;
        setPlayUrl(urlWithProxy);
        setLoadedStream({
          provider: historyProviderRef.current,
          providerId: targetProviderId,
          episodeIndex: Number(ep),
          mode,
        });
        setStreamRevision((r) => {
          const next = r + 1;
          deferredHistoryUpsertRef.current = { revision: next, ep };
          return next;
        });
        lastHistoryEntryRef.current = buildWatchHistoryEntry(
          episode,
          ep,
          historyProviderRef.current,
          null,
          mode
        );
        void syncAniListProgress(Number(ep));
      } catch (err) {
        if (activeLoadTokenRef.current !== loadToken) return;
        setError(err instanceof Error ? err.message : "Failed to load stream");
      } finally {
        if (activeLoadTokenRef.current === loadToken) {
          setLoadingEpisode(false);
          setTranscodeProgress(null);
        }
      }
    },
    [episode, clearReconnectTimeout, syncAniListProgress]
  );

  useEffect(() => {
    if (!episode?.id) {
      anilistListRef.current = null;
      anilistSyncedEpisodeRef.current = null;
      return;
    }

    // Prefer a resolved AniList id from show details; never assume episode.id is AniList
    // (provider-native numeric ids — e.g. anidb.app — collide with AniList media ids).
    const fromEpisode = Number(episode.id);
    const mediaId =
      Number.isInteger(fromEpisode) && fromEpisode > 0 && episode.id !== episode.providerId
        ? fromEpisode
        : null;

    if (mediaId == null) {
      anilistListRef.current = null;
      return;
    }

    anilistListRef.current = { mediaId };

    let cancelled = false;
    void (async () => {
      try {
        const status = await window.anilist.getStatus();
        if (!status.connected || cancelled) return;
        const details = await window.anilist.getShowDetails(mediaId);
        if (cancelled) return;
        const listEntry = details.mediaListEntry;
        anilistListRef.current = {
          mediaId,
          listEntryId: listEntry?.id,
          currentStatus: listEntry?.status as AniListMediaListStatus | undefined,
          totalEpisodes: details.episodes ?? undefined,
        };
      } catch {
        if (!cancelled) anilistListRef.current = { mediaId };
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [episode?.id, episode?.providerId]);

  useEffect(() => {
    if (showLoading || !showDetails) return;
    const mediaId = showDetails.anilistMediaId;
    if (mediaId == null) return;

    const prev = anilistListRef.current;
    const next = {
      mediaId,
      listEntryId: showDetails.anilistListEntry?.id ?? prev?.listEntryId,
      currentStatus:
        (showDetails.anilistListEntry?.status as AniListMediaListStatus | undefined) ??
        prev?.currentStatus,
      totalEpisodes: prev?.totalEpisodes,
    };
    const subCount = showDetails.episodes.sub?.length ?? 0;
    const dubCount = showDetails.episodes.dub?.length ?? 0;
    const totalEpisodes = Math.max(subCount, dubCount);
    if (totalEpisodes > 0) {
      next.totalEpisodes = totalEpisodes;
    }
    anilistListRef.current = next;
    if (playUrl) {
      void syncAniListProgress(currentEpisode);
    }
  }, [showLoading, showDetails, playUrl, currentEpisode, syncAniListProgress]);

  useEffect(() => {
    if (!episode) return;
    setCurrentEpisode(episode.index);
    playbackModeRef.current = episode.mode;
    setPlaybackMode(episode.mode);
  }, [episode?.id, episode?.providerId, episode?.index, episode?.mode]);

  /**
   * Look a show up on a specific host and return its id **on that host**.
   *
   * Provider ids are host-specific and cannot be compared with each other:
   * AnimeUnity exposes the AniList media id in its search results, HiAnime only
   * its own slug, and `episode.id` is whatever the host that recorded the entry
   * used. The previous revision matched `episode.id` against the target host's
   * result ids and fell back to `results[0]`, which opened the *first season* of a
   * show being watched in its second — indistinguishable, to the user, from "the
   * host switch is broken".
   *
   * The lookup now walks several spellings of the title (see
   * `buildShowSearchQueries`) and scores the candidates (see `show-matching.ts`),
   * treating the AniList id as decisive and refusing to answer when the only
   * candidates disagree about the season.
   */
  const searchCacheRef = useRef(new Map<string, { at: number; results: ShowSearchResult[] }>());

  const searchProviderCached = useCallback(
    async (query: string, provider: HistoryEntry["provider"]): Promise<ShowSearchResult[]> => {
      const key = `${provider}\u0000${query.toLowerCase()}`;
      const cached = searchCacheRef.current.get(key);
      if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL_MS) return cached.results;
      const results = await window.streamProvider.search(query, undefined, provider);
      searchCacheRef.current.set(key, { at: Date.now(), results });
      return results;
    },
    []
  );

  const resolveShowOnProvider = useCallback(
    async (
      targetProvider: HistoryEntry["provider"],
      titles: string[],
      anilistMediaId: number | null,
      episodeIndex: number | null
    ): Promise<{ providerId: string; provider: HistoryEntry["provider"] } | null> => {
      const queries = buildShowSearchQueries(titles);
      if (queries.length === 0) return null;

      const matchQuery: ShowMatchQuery = { titles, anilistMediaId, episodeIndex };
      const candidates = new Map<string, ShowSearchResult>();

      for (const query of queries) {
        let results: ShowSearchResult[] = [];
        try {
          results = await searchProviderCached(query, targetProvider);
        } catch {
          // A single failing query must not abandon the lookup.
          continue;
        }
        for (const result of results) {
          if (!candidates.has(result.providerId)) candidates.set(result.providerId, result);
        }

        const found = [...candidates.values()];
        // The provider confirmed the AniList entry: no further spelling needed.
        if (found.some((candidate) => isDecisiveShowMatch(candidate, anilistMediaId))) break;
        const confident = pickBestShowMatch(found, matchQuery);
        if (confident && scoreShowCandidate(confident, matchQuery) >= CONFIDENT_MATCH_SCORE) break;
      }

      const best = pickBestShowMatch([...candidates.values()], matchQuery);
      if (!best) return null;
      logPlaybackInfo("host-switch-matched", {
        provider: targetProvider,
        providerId: best.providerId,
        score: scoreShowCandidate(best, matchQuery),
      });
      return { providerId: best.providerId, provider: targetProvider };
    },
    [searchProviderCached]
  );

  /**
   * Titles for the show, richest first.
   *
   * `showDetails` is the best source but only exists after a successful load, so
   * the route episode's titles are the fallback on a cold open. Every spelling is
   * tried because catalogues index different ones: AnimeUnity answers "Mou Ippon"
   * and "Mahou Shoujo Magical Destroyers" but not "Ippon! again" or "Magical Girl
   * Magical Destroyers".
   */
  const showTitleCandidates = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const add = (value: string | null | undefined): void => {
      const trimmed = typeof value === "string" ? value.trim() : "";
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(trimmed);
    };
    add(showDetails?.title.english);
    add(episode?.title.english);
    add(showDetails?.title.romaji);
    add(episode?.title.romanji);
    add(showDetails?.title.native);
    add(episode?.title.native);
    return list;
  }, [showDetails, episode]);

  /**
   * AniList media id for the show being watched — the only id that means the same
   * thing on every host. Never assume a provider-native numeric id is AniList.
   */
  const anilistMediaIdForLookup = useMemo(() => {
    const fromDetails = showDetails?.anilistMediaId;
    if (typeof fromDetails === "number" && Number.isInteger(fromDetails) && fromDetails > 0) {
      return fromDetails;
    }
    const fromEpisode = Number(episode?.id);
    if (Number.isInteger(fromEpisode) && fromEpisode > 0 && episode?.id !== episode?.providerId) {
      return fromEpisode;
    }
    return null;
  }, [showDetails?.anilistMediaId, episode?.id, episode?.providerId]);

  /**
   * Guarantees the initial load runs exactly once per route episode.
   *
   * The cross-host repair below mutates state (`resolvedProviderId`,
   * `historyProviderRef`) that also feeds this effect's dependencies, so without
   * a latch the effect could re-enter and load the stream twice.
   */
  const didInitialLoadRef = useRef<string | null>(null);

  useEffect(() => {
    if (!episode || disabledHistoryProvider) return;

    /*
     * Wait for the configured host to be known before latching the initial load:
     * `loadStream` needs it to decide where to send `providerId`, and latching
     * first would leave the episode unloaded until something else re-triggered it.
     */
    if (!historyProviderOverride && !streamProviderOverride && !activeProviderName) return;

    const loadKey = `${episode.id}:${episode.index}:${episode.mode}`;
    if (didInitialLoadRef.current === loadKey) return;
    didInitialLoadRef.current = loadKey;

    const resumeFrom = resumeFromMs != null && resumeFromMs > 0 ? resumeFromMs / 1000 : undefined;

    /**
     * A history entry carries `episode.providerId` from the host that recorded
     * it. When the user resumes onto a *different* host, that id is foreign to
     * the active provider and must not be sent to it: HiAnime misreads
     * AnimeUnity's `{id}-{slug}` as catalog id 2 and reports "episode not found",
     * and the same failure leaves `playUrl` empty so the Host picker locks,
     * forcing a trip to Settings. Provider ids are never portable, so look the
     * show up on the target host first.
     */
    const storedId = state?.episode?.providerId ?? null;
    const targetProvider = historyProviderOverride ?? streamProviderOverrideRef.current;
    const needsCrossHostLookup =
      historyProviderOverride != null &&
      storedId != null &&
      !providerIdBelongsToProvider(storedId, historyProviderOverride);

    if (!needsCrossHostLookup) {
      void loadStream(String(episode.index), resumeFrom != null ? { resumeFrom } : undefined);
      return;
    }

    const loadTokenBefore = activeLoadTokenRef.current;
    void (async () => {
      const resolved = await resolveShowOnProvider(
        historyProviderOverride,
        showTitleCandidates,
        anilistMediaIdForLookup,
        episode.index
      );
      // The lookup takes seconds; whatever was opened in the meantime wins.
      if (activeLoadTokenRef.current !== loadTokenBefore) return;
      if (resolved) {
        resolvedProviderIdRef.current = resolved.providerId;
        setResolvedProviderId(resolved.providerId);
      }
      await loadStream(String(episode.index), {
        ...(resumeFrom != null ? { resumeFrom } : {}),
        ...(resolved ? { providerId: resolved.providerId } : {}),
        provider: targetProvider ?? historyProviderOverride,
      });
    })();
  }, [
    activeProviderName,
    disabledHistoryProvider,
    episode,
    historyProviderOverride,
    loadStream,
    resolveShowOnProvider,
    resumeFromMs,
    showTitleCandidates,
    anilistMediaIdForLookup,
    state?.episode?.providerId,
    streamProviderOverride,
  ]);

  /**
   * Continue on the host that owns this provider id.
   *
   * A watch route can carry an id recorded by a *different* host than the one in
   * use: a card from a list fetched before the host setting changed, a history
   * entry resumed from another page, a show page left open across the switch.
   * `useShowDetails` reports which host actually answered for the id, and if that
   * is not where the stream was requested, the request is simply repeated there —
   * the id is evidence, the setting is only a preference.
   *
   * This replaces the previous behaviour of handing the id to the configured host
   * regardless: AnimeUnity answers its error page for a HiAnime slug
   * (`/anime/magical-destroyers-4410` → "AnimeUnity request failed (500)"), and
   * HiAnime can resolve a foreign id to an unrelated show.
   */
  const recoveryAttemptRef = useRef<string | null>(null);

  useEffect(() => {
    if (!episode || disabledHistoryProvider) return;
    if (!showProvider) return;
    // An explicit choice for this session always wins over the detected owner.
    if (streamProviderOverride) return;
    const usedHost = lastLoadProviderRef.current;
    if (usedHost == null || usedHost === showProvider) return;

    const attemptKey = `owner:${episode.id}:${String(currentEpisode)}:${showProvider}`;
    if (recoveryAttemptRef.current === attemptKey) return;
    recoveryAttemptRef.current = attemptKey;

    logPlaybackInfo("host-recovery", { from: usedHost, to: showProvider });
    void loadStream(String(currentEpisode), {
      providerId: resolvedProviderIdRef.current ?? undefined,
      provider: showProvider,
    });
  }, [
    currentEpisode,
    disabledHistoryProvider,
    episode,
    loadStream,
    showProvider,
    streamProviderOverride,
  ]);

  /**
   * Last resort when no enabled host could resolve the id at all.
   *
   * The stored id may be stale (renamed slug, removed catalogue entry) while the
   * show is still on that host under another id. Look it up by title with the
   * same scored matcher the Host menu uses; the lookup refuses weak matches, so a
   * show that is genuinely missing stays an error instead of silently becoming a
   * different title.
   */
  useEffect(() => {
    if (!episode || disabledHistoryProvider) return;
    if (!showError) return;
    const provider = streamProviderOverride ?? activeProviderName;
    if (!provider) return;
    const attemptKey = `title:${episode.id}:${String(currentEpisode)}:${provider}`;
    if (recoveryAttemptRef.current === attemptKey) return;
    recoveryAttemptRef.current = attemptKey;

    const loadTokenBefore = activeLoadTokenRef.current;
    void (async () => {
      const resolved = await resolveShowOnProvider(
        provider,
        showTitleCandidates,
        anilistMediaIdForLookup,
        currentEpisode
      );
      // The lookup takes seconds; whatever was opened in the meantime wins.
      if (activeLoadTokenRef.current !== loadTokenBefore) return;
      // Same id the failing request already used: the title was never the
      // problem, so retrying with it would only fail again.
      if (!resolved || resolved.providerId === resolvedProviderIdRef.current) return;
      logPlaybackInfo("title-recovery", {
        provider,
        from: resolvedProviderIdRef.current,
        to: resolved.providerId,
      });
      resolvedProviderIdRef.current = resolved.providerId;
      setResolvedProviderId(resolved.providerId);
      await loadStream(String(currentEpisode), {
        providerId: resolved.providerId,
        provider,
      });
    })();
  }, [
    activeProviderName,
    anilistMediaIdForLookup,
    currentEpisode,
    disabledHistoryProvider,
    episode,
    loadStream,
    resolveShowOnProvider,
    showError,
    showTitleCandidates,
    streamProviderOverride,
  ]);

  useEffect(() => {
    if (showLoading || !episode || !playUrl) return;
    const pending = deferredHistoryUpsertRef.current;
    if (!pending || pending.revision !== streamRevision) return;

    const prev = lastHistoryEntryRef.current;
    const entry = buildWatchHistoryEntry(
      episode,
      pending.ep,
      historyProviderRef.current,
      showDetails,
      playbackModeRef.current
    );
    const video = videoRef.current;
    if (video && !Number.isNaN(video.currentTime) && video.currentTime > 0) {
      entry.currentDurationMs = Math.max(
        entry.currentDurationMs,
        Math.floor(video.currentTime * 1000)
      );
    }
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      entry.totalDurationMs = Math.floor(video.duration * 1000);
    } else if (prev && prev.id === entry.id && prev.totalDurationMs > 0) {
      entry.totalDurationMs = prev.totalDurationMs;
    }
    lastHistoryEntryRef.current = entry;
    deferredHistoryUpsertRef.current = null;
  }, [showLoading, showDetails, playUrl, episode, streamRevision]);

  useEffect(() => {
    return () => {
      clearReconnectTimeout();
      activeLoadTokenRef.current += 1;
      const transcodeUrl = activeTranscodeUrlRef.current;
      const transcodeVariant = activeTranscodeVariantRef.current;
      activeTranscodeUrlRef.current = null;
      activeTranscodeVariantRef.current = null;
      if (transcodeUrl) {
        void window.streamProvider.cancelTranscodedStream(transcodeUrl, transcodeVariant);
      }
    };
  }, [clearReconnectTimeout]);

  const onEpisodeSelect = useCallback(
    (ep: string, mode?: Episode["mode"]) => {
      const nextMode = mode ?? playbackModeRef.current;
      if (Number(ep) === currentEpisode && nextMode === playbackModeRef.current) return;
      setCurrentEpisode(Number(ep));
      anilistSyncedEpisodeRef.current = null;
      lastPlaybackTimeRef.current = null;
      void (async () => {
        await syncHistoryProgress();
        await loadStream(ep, { mode: nextMode });
      })();
    },
    [currentEpisode, loadStream, syncHistoryProgress]
  );

  const isPartyGuest = party.role === "guest" && isPartyEpisode;
  const onSidebarSelect = useCallback(
    (index: number, mode: Episode["mode"]) => {
      // The host picks the episode for everybody.
      if (isPartyGuest) return;
      onEpisodeSelect(String(index), mode);
    },
    [isPartyGuest, onEpisodeSelect]
  );

  /**
   * The provider id the series page can actually open, or null when none of the
   * known ids is usable.
   *
   * `showDetails.providerId` is the id the provider itself answered with, so it is
   * authoritative. Every other source can carry an AniList media id — reaching the
   * player from an AniList list or the home carousel puts one in `episode.id`, and
   * `resolvedProviderId` only gets corrected once the cross-host repair has run —
   * and a bare integer is not a provider id. Navigating with one produced
   * `hianime.at/watch/134131` → 404, so such ids are rejected rather than sent.
   */
  const openShowPage = useCallback(() => {
    if (!showPageProviderId) return;
    const params = new URLSearchParams({ providerId: showPageProviderId });
    /*
     * The playing provider is carried across as well, for the same reason as on the
     * home page: the id is only resolvable by the host that issued it, and the
     * configured default may differ from the one this episode came from.
     */
    const provider = showProviderRef.current ?? historyProviderRef.current ?? undefined;
    navigate(`/show/${encodeURIComponent(showPageProviderId)}?${params.toString()}`, {
      state: provider ? { provider } : undefined,
    });
  }, [navigate, showPageProviderId]);

  const onQualitySelect = useCallback(
    (qualityId: string) => {
      const stream = activeStreamRef.current;
      if (!stream || !qualityId || qualityId === selectedQuality) return;

      void (async () => {
        activeLoadTokenRef.current += 1;
        const loadToken = activeLoadTokenRef.current;
        const resumeFrom = videoRef.current?.currentTime;
        if (resumeFrom != null && resumeFrom > 0) {
          resumeAfterLoadRef.current = resumeFrom;
        }

        const previousUrl = activeTranscodeUrlRef.current;
        const previousVariant = activeTranscodeVariantRef.current;
        if (previousUrl) {
          activeTranscodeUrlRef.current = null;
          activeTranscodeVariantRef.current = null;
          void window.streamProvider.cancelTranscodedStream(previousUrl, previousVariant);
        }

        setSelectedQuality(qualityId);
        setLoadingEpisode(true);
        setPlaybackError(null);
        setError(null);
        setPlayUrl("");

        try {
          const { url, referer } = stream;
          const base = await window.streamProvider.getStreamProxyBaseUrl();
          const shouldTranscode = shouldUseServerTranscode(url);
          if (shouldTranscode) {
            activeTranscodeUrlRef.current = url;
            activeTranscodeVariantRef.current = qualityId;
            setTranscodeProgress({
              active: true,
              progressPercent: 0,
              message: "Switching quality...",
            });
            await window.streamProvider.prepareTranscodedStream(url, referer, qualityId);
            if (activeLoadTokenRef.current !== loadToken) return;
            setTranscodeProgress({
              active: false,
              progressPercent: 100,
              message: "Ready to play",
            });
          }

          // Re-evaluate the fidelity warning against the ladder we actually got.
          try {
            const snapshot = await window.streamProvider.getLastQualitySnapshot();
            setQualityWarning(buildQualityWarning(streamQualitiesRef.current, snapshot));
          } catch {
            // best-effort
          }

          const variantQuery = `&variant=${encodeURIComponent(qualityId)}`;
          const urlWithProxy = shouldTranscode
            ? `${base}/transcode/playlist.m3u8?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}${variantQuery}`
            : `${base}/stream/playlist.m3u8?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}${variantQuery}`;
          if (activeLoadTokenRef.current !== loadToken) return;
          setPlayUrl(urlWithProxy);
          setStreamRevision((r) => r + 1);
        } catch (err) {
          if (activeLoadTokenRef.current !== loadToken) return;
          setError(err instanceof Error ? err.message : "Failed to switch quality");
        } finally {
          if (activeLoadTokenRef.current === loadToken) {
            setLoadingEpisode(false);
            setTranscodeProgress(null);
          }
        }
      })();
    },
    [selectedQuality]
  );

  const retryStream = useCallback(() => {
    if (!Number.isFinite(currentEpisode)) return;
    clearReconnectTimeout();
    autoReconnectAttemptRef.current = 0;
    const resumeFrom = getPlaybackPosition() || lastPlaybackTimeRef.current;
    setPlayUrl("");
    setPlaybackError(null);
    setError(null);
    void loadStream(currentEpisode.toString(), resumeFrom != null ? { resumeFrom } : undefined);
  }, [clearReconnectTimeout, currentEpisode, getPlaybackPosition, loadStream]);

  /**
   * Switch to another host for the episode playing right now.
   *
   * The reason this exists: a source can be missing Italian subtitles for an
   * episode, and the fix is to try a different host without leaving the page or
   * losing the current position.
   *
   * Two things make it more than a flag flip:
   *
   *  - Provider ids are host-specific, so the show is looked up again on the
   *    target host. The match is scored on the AniList id and the title, and it
   *    refuses to answer when the candidates disagree about the season
   *    (see `lib/show-matching.ts`) — opening the wrong season is what made host
   *    switching look broken.
   *  - Playback position is carried over, so switching hosts does not restart
   *    the episode.
   */
  const handleProviderSwitch = useCallback(
    (nextProvider: HistoryEntry["provider"]) => {
      if (!nextProvider || nextProvider === streamProviderOverride) return;

      void (async () => {
        setSwitchingProvider(true);
        setError(null);
        const resumeFrom = getPlaybackPosition();
        const loadTokenBefore = activeLoadTokenRef.current;

        try {
          if (showTitleCandidates.length === 0) {
            setError("Cannot switch host: the show title is unknown.");
            return;
          }

          const resolved = await resolveShowOnProvider(
            nextProvider,
            showTitleCandidates,
            anilistMediaIdForLookup,
            currentEpisode
          );
          // Another episode was picked during the lookup; keep that one.
          if (activeLoadTokenRef.current !== loadTokenBefore) return;
          if (!resolved) {
            setError(
              `This show is not available on the selected host. Try another one from the Host menu.`
            );
            return;
          }

          // Update the mirrors immediately: the reload below reads them for any
          // follow-up work (quality change, reconnect) before React re-renders.
          resolvedProviderIdRef.current = resolved.providerId;
          streamProviderOverrideRef.current = nextProvider;
          setResolvedProviderId(resolved.providerId);
          setStreamProviderOverride(nextProvider);

          await loadStream(String(currentEpisode), {
            mode: playbackModeRef.current,
            resumeFrom,
            providerId: resolved.providerId,
            provider: nextProvider,
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : "Failed to switch host");
        } finally {
          setSwitchingProvider(false);
        }
      })();
    },
    [
      currentEpisode,
      anilistMediaIdForLookup,
      getPlaybackPosition,
      loadStream,
      resolveShowOnProvider,
      showTitleCandidates,
      streamProviderOverride,
    ]
  );

  const handleVideoError = useCallback(() => {
    const el = videoRef.current;
    const mediaError = el?.error;
    logPlaybackFailure("video-element-error", {
      currentTime: el?.currentTime ?? null,
      readyState: el?.readyState ?? null,
      networkState: el?.networkState ?? null,
      mediaErrorCode: mediaError?.code ?? null,
      mediaErrorMessage: mediaError?.message ?? null,
    });
    const t = getPlaybackPosition();
    lastPlaybackTimeRef.current = t > 0 ? t : lastPlaybackTimeRef.current;

    const ep = currentEpisode;

    autoReconnectAttemptRef.current += 1;
    const n = autoReconnectAttemptRef.current;

    if (n <= MAX_AUTO_RECONNECT) {
      const delayMs = n === 1 ? 0 : Math.min(1000 * 2 ** (n - 2), 8000);
      clearReconnectTimeout();
      setPlayUrl("");
      setPlaybackError(null);
      const run = () => {
        void loadStream(ep.toString(), t > 0 ? { resumeFrom: t } : undefined);
      };
      if (delayMs === 0) {
        run();
      } else {
        reconnectTimeoutRef.current = setTimeout(() => {
          reconnectTimeoutRef.current = null;
          run();
        }, delayMs);
      }
      return;
    }

    autoReconnectAttemptRef.current = 0;
    setPlaybackError(
      "Stream interrupted (e.g. network lost or server error). Reconnect automatically failed; try again or check your connection."
    );
  }, [clearReconnectTimeout, currentEpisode, getPlaybackPosition, loadStream]);

  /*
   * A layout effect, because its cleanup still finds the video. By the time a normal
   * effect is cleaned up React has cleared the ref, and leaving the player while it
   * plays would lose the position.
   */
  useLayoutEffect(() => {
    return () => {
      void syncHistoryProgress({ sync: true });
    };
  }, [syncHistoryProgress]);

  // So a crash or a power cut costs seconds, not the whole episode.
  useEffect(() => {
    const timer = setInterval(() => {
      if (videoRef.current && !videoRef.current.paused) void syncHistoryProgress();
    }, HISTORY_SAVE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [syncHistoryProgress]);

  useEffect(() => {
    const flushSyncOnExit = () => {
      void syncHistoryProgress({ sync: true });
    };
    const flushAsyncOnHidden = () => {
      void syncHistoryProgress();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushAsyncOnHidden();
      }
    };
    window.addEventListener("beforeunload", flushSyncOnExit);
    window.addEventListener("pagehide", flushSyncOnExit);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", flushSyncOnExit);
      window.removeEventListener("pagehide", flushSyncOnExit);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [syncHistoryProgress]);

  if (!episode) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 min-h-0">
        <p className="text-muted-foreground">
          No episode selected. Go back and pick an episode to play.
        </p>
        <Button type="button" variant="outline" onClick={goBack}>
          Go back
        </Button>
      </div>
    );
  }

  if (disabledHistoryProvider) {
    return (
      <>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 min-h-0">
          <p className="text-muted-foreground">This watch history entry can&apos;t be resumed.</p>
          <Button type="button" variant="outline" onClick={goBack}>
            Go back
          </Button>
        </div>
        <DisabledStreamProviderDialog
          provider={disabledHistoryProvider}
          open
          onOpenChange={(open) => {
            if (!open) {
              goBack();
            }
          }}
        />
      </>
    );
  }

  const displayName =
    showDetails?.title.english ??
    showDetails?.title.romaji ??
    showDetails?.title.native ??
    episode.title.english ??
    episode.title.romanji ??
    episode.title.native ??
    "Unknown";

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col lg:flex-row">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Slim strip above the player; renders nothing when no party is active. */}
        <PartyStatusBar driftMs={partyDriftMs} isPartyEpisode={isPartyEpisode} />
        <WatchVideoPlayerShell
          playUrl={playUrl}
          streamRevision={streamRevision}
          forceHls={streamIsHls}
          loadingEpisode={loadingEpisode}
          transcodeProgress={transcodeProgress}
          streamError={error}
          playbackError={playbackError}
          displayName={displayName}
          isDub={playbackMode === "dub"}
          showLoading={showLoading}
          hasShowDetails={Boolean(showDetails)}
          showError={showError}
          currentEpisode={currentEpisode}
          videoRef={videoRef}
          isPartyEpisode={isPartyEpisode}
          onPartyDrift={setPartyDriftMs}
          subtitleTracks={subtitleTracks}
          streamQualities={streamQualities}
          selectedQuality={selectedQuality}
          qualityWarning={qualityWarning}
          availableHosts={availableHosts}
          currentHost={currentHostName}
          switchingHost={switchingProvider}
          /*
           * Keep the Host picker reachable after a failed load. Without this the
           * only way out of a broken source was to go back to Settings, because
           * the picker was disabled while `playUrl` was still empty.
           */
          canSwitchHost={Boolean(error) || Boolean(playbackError)}
          /*
           * AnimeUnity ships Japanese audio with Italian subtitles already burned
           * into the video, so it reports no selectable track. Naming that case
           * lets the subtitle panel explain itself rather than appear broken.
           */
          hardcodedSubtitles={currentHostName === "animeunity" && subtitleTracks.length === 0}
          onHostSelect={handleProviderSwitch}
          onBack={goBack}
          onQualitySelect={onQualitySelect}
          onRetryStream={retryStream}
          onLoadedMetadata={handleVideoLoadedMetadata}
          onPause={handleVideoPause}
          onEnded={handleVideoEnded}
          onPlaying={handleVideoPlaying}
          onError={handleVideoError}
        />
      </div>
      <WatchEpisodeSidebar
        episodes={sidebarEpisodes}
        currentEpisode={currentEpisode}
        currentMode={playbackMode}
        loading={showLoading}
        selecting={loadingEpisode}
        onSelectEpisode={onSidebarSelect}
        showName={displayName}
        onOpenShow={showPageProviderId ? openShowPage : undefined}
      />
    </div>
  );
}
