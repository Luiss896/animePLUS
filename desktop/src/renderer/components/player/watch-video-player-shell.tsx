import { ArrowLeft, Camera, Loader2, TriangleAlert } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";

import { ProgressLine } from "@/renderer/components/koma/progress-line";
import { SpeedLines } from "@/renderer/components/koma/speed-lines";
import { PartyStage } from "@/renderer/components/watch-party/party-stage";
import { useWatchParty } from "@/renderer/features/watch-party/party-provider";
import {
  type SubtitlePreferences,
  readSubtitlePreferences,
  subtitleCueVariables,
  writeSubtitlePreferences,
} from "@/renderer/helpers/player/subtitle-preferences";
import { useOs } from "@/renderer/hooks/use-os";
import type { ShaderPipelineHandle } from "@/renderer/lib/anime4k-webgpu-renderer";
import { saveShaderComparison } from "@/renderer/lib/save-shader-comparison";
import type { ShaderFrameStats } from "@/renderer/lib/shader-render-loop";
import {
  DEFAULT_SHADER_VIEW,
  SHADER_ZOOM_LEVELS,
  type ShaderView,
  normalizeShaderView,
} from "@/renderer/lib/shader-view";
import { cn, rangeFill } from "@/renderer/lib/utils";
import {
  DEFAULT_SHADER_PRESET_ID,
  SHADER_PRESETS,
  SHADER_PRESET_IDS,
  SHADER_STRENGTH,
  type ShaderPresetId,
} from "@/shared/shader-presets";

import { Button } from "../ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Anime4kShaderOverlay, type Anime4kShaderStatus } from "./anime4k-shader-overlay";
import { SubtitlePanel } from "./subtitle-panel";
import { type PlayerSubtitleTrack, VideoJsReactPlayer } from "./videojs-react-player";

/* Radix repeats the whole option inside the trigger, so its note is hidden there. */
const watchSelectTriggerClass =
  "clickable max-w-[170px] shrink-0 text-sm text-white hover:text-white focus-visible:underline disabled:opacity-50 [&>span]:truncate [&_[data-note]]:hidden";

const watchSelectContentClass = "z-[120] max-h-[min(26rem,70vh)] w-[min(20rem,85vw)]";

const watchSelectItemClass = "py-2.5";

const watchSelectNoteClass = "text-[13px] font-medium leading-snug text-muted-foreground";

const SHADER_LABELS: Record<ShaderPresetId, string> = SHADER_PRESET_IDS.reduce(
  (acc, id) => {
    acc[id] = SHADER_PRESETS[id].label;
    return acc;
  },
  {} as Record<ShaderPresetId, string>
);

const shaderToolButtonClass =
  "border-b-2 border-transparent py-1 text-[13px] text-white/70 outline-none hover:text-white focus-visible:text-white focus-visible:underline aria-pressed:border-accent-glow aria-pressed:text-white";

function describeShaderCost(stats: ShaderFrameStats): string {
  const budget = stats.frameIntervalMs ? ` of ${stats.frameIntervalMs.toFixed(1)}` : "";
  const cost = stats.gpuMs == null ? "" : ` · GPU ${stats.gpuMs.toFixed(1)}${budget} ms per frame`;
  const skipped = stats.skippedFrames > 0 ? ` · ${stats.skippedFrames} frames skipped` : "";
  return cost + skipped;
}

/**
 * How far the "skip intro" control jumps.
 *
 * Every anime source shows the opening inside the episode, so there is no
 * separate item to skip: the only way to get past it is to move the playhead.
 * 90 seconds covers the usual TV opening (1:25 to 1:30 plus the cold open that
 * sometimes precedes it) while staying short enough that landing a few seconds
 * into the episode is a harmless correction rather than a lost scene.
 *
 * The range it is offered in matters as much as the amount:
 *
 *  - Before `INTRO_SKIP_VISIBLE_FROM_SECONDS` the button would be offered before
 *    the opening has actually started, inviting an accidental jump on every load.
 *  - After `INTRO_SKIP_WINDOW_SECONDS` the opening has passed for any normal
 *    episode, so the same jump would silently cut content. Hiding it there is
 *    what keeps this from being a second, unlabelled seek-forward button.
 */
const INTRO_SKIP_SECONDS = 90;
const INTRO_SKIP_VISIBLE_FROM_SECONDS = 1;
const INTRO_SKIP_WINDOW_SECONDS = 120;

interface WatchVideoPlayerShellProps {
  playUrl: string;
  streamRevision: number;
  /** Provider says the source is HLS even though the URL carries no hint. */
  forceHls?: boolean;
  loadingEpisode: boolean;
  transcodeProgress: {
    active: boolean;
    progressPercent: number | null;
    message: string;
  } | null;
  streamError: string | null;
  playbackError: string | null;
  displayName: string;
  isDub: boolean;
  showLoading: boolean;
  hasShowDetails: boolean;
  showError: string | null;
  currentEpisode: number;
  videoRef: React.RefObject<HTMLVideoElement>;
  /** Watch party: false when this is not the episode the room is watching. */
  isPartyEpisode: boolean;
  onPartyDrift: (driftMs: number | null) => void;
  subtitleTracks?: PlayerSubtitleTrack[];
  /**
   * True when the current source burns subtitles into the video and therefore
   * offers no selectable track (AnimeUnity publishes Italian subs this way).
   * The panel then explains why nothing can be toggled.
   */
  hardcodedSubtitles?: boolean;
  streamQualities?: Array<{ id: string; label: string }>;
  selectedQuality?: string | null;
  /** Warn when no 1080p rendition exists upstream, or when none could be probed. */
  qualityWarning?: string | null;
  /** Hosts the user can switch to without leaving the episode. */
  availableHosts?: Array<{ id: string; label: string }>;
  /** Host currently in use, used to label the picker. */
  currentHost?: string | null;
  /** True while a host switch is resolving the show on the new source. */
  switchingHost?: boolean;
  /**
   * Keep the Host picker usable even though no stream loaded. Without this, a
   * failed load left the picker disabled and the user had to go back to
   * Settings to escape a broken source.
   */
  canSwitchHost?: boolean;
  onHostSelect?: (providerId: string) => void;
  onBack: () => void;
  onQualitySelect?: (qualityId: string) => void;
  onRetryStream: () => void;
  onLoadedMetadata: React.ReactEventHandler<HTMLVideoElement>;
  onPause: React.ReactEventHandler<HTMLVideoElement>;
  onEnded: React.ReactEventHandler<HTMLVideoElement>;
  onPlaying: React.ReactEventHandler<HTMLVideoElement>;
  onError: React.ReactEventHandler<HTMLVideoElement>;
}

export function WatchVideoPlayerShell({
  playUrl,
  streamRevision,
  forceHls,
  loadingEpisode,
  transcodeProgress,
  streamError,
  playbackError,
  displayName,
  isDub,
  showLoading,
  hasShowDetails,
  showError,
  currentEpisode,
  videoRef,
  isPartyEpisode,
  onPartyDrift,
  subtitleTracks,
  hardcodedSubtitles,
  streamQualities,
  selectedQuality,
  qualityWarning,
  availableHosts,
  currentHost,
  switchingHost,
  canSwitchHost,
  onHostSelect,
  onBack,
  onQualitySelect,
  onRetryStream,
  onLoadedMetadata,
  onPause,
  onEnded,
  onPlaying,
  onError,
}: WatchVideoPlayerShellProps) {
  const isMac = useOs() === "darwin";
  const shellRef = useRef<HTMLDivElement | null>(null);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [arePlayerControlsVisible, setArePlayerControlsVisible] = useState(true);
  const [isTopChromeHovered, setIsTopChromeHovered] = useState(false);
  const [isSubtitleSelectOpen, setIsSubtitleSelectOpen] = useState(false);
  const [isQualitySelectOpen, setIsQualitySelectOpen] = useState(false);
  const [isShaderSelectOpen, setIsShaderSelectOpen] = useState(false);
  const [isHostSelectOpen, setIsHostSelectOpen] = useState(false);
  const [activeSubtitleLabel, setActiveSubtitleLabel] = useState<string | null>(null);
  const { session: party, confirmShader } = useWatchParty();
  const isPartyGuest = party.role === "guest" && isPartyEpisode && party.hostPresent;
  /** In a watch party the shader is chosen once and carried to the next episodes. */
  const [shaderPreset, setShaderPreset] = useState<ShaderPresetId>(
    party.shader ?? DEFAULT_SHADER_PRESET_ID
  );
  const [shaderStrength, setShaderStrength] = useState(SHADER_STRENGTH.default);
  const shaderHandleRef = useRef<ShaderPipelineHandle | null>(null);
  const [captureMessage, setCaptureMessage] = useState<string | null>(null);
  const captureCountRef = useRef(0);
  const [shaderStatus, setShaderStatus] = useState<Anime4kShaderStatus>({
    kind: "idle",
  });
  const [shaderView, setShaderView] = useState<ShaderView>(DEFAULT_SHADER_VIEW);
  const [shaderStats, setShaderStats] = useState<ShaderFrameStats | null>(null);
  const isComparing = shaderStatus.kind === "active" && shaderView.comparing;

  /*
   * Intro skip state.
   *
   * `playbackSeconds` mirrors the media element's own clock because the shell does
   * not receive playback position as a prop: the <video> is the source of truth,
   * and reading it once per `timeupdate` (about four times a second) is cheaper
   * than lifting playback state up into the watch page, which re-renders the
   * player tree.
   *
   * `introSkipped` is latched per stream rather than derived from the clock alone:
   * after a jump of 90 seconds the playhead is still inside the visible window for
   * another half minute, and a button that keeps offering the same jump reads as
   * broken.
   */
  const [playbackSeconds, setPlaybackSeconds] = useState(0);
  const [introSkipped, setIntroSkipped] = useState(false);

  /*
   * Subtitle appearance lives here rather than in the watch page because it is
   * purely presentational: the values are written as CSS custom properties that
   * `.oa-cue-scope video::cue` reads. They persist across sessions via
   * localStorage, so the styling is chosen once and then simply applies.
   */
  const [subtitlePreferences, setSubtitlePreferences] = useState<SubtitlePreferences>(() =>
    readSubtitlePreferences()
  );

  useEffect(() => {
    writeSubtitlePreferences(subtitlePreferences);
  }, [subtitlePreferences]);

  const cueVariables = useMemo(
    () => subtitleCueVariables(subtitlePreferences),
    [subtitlePreferences]
  );

  useEffect(() => {
    // A new stream means the old pipeline is gone; reset the reported status so
    // a stale "active" badge is never shown over a fresh source.
    setShaderStatus({ kind: "idle" });
  }, [streamRevision]);

  const hasPartyShader = party.shader !== null;
  useEffect(() => {
    if (hasPartyShader) confirmShader(shaderPreset);
  }, [hasPartyShader, confirmShader, shaderPreset]);

  /** Nothing left to wait for: the first frame is drawn, or there is no shader to run. */
  const isShaderReady =
    shaderPreset === "off" ||
    shaderStatus.kind === "unsupported" ||
    (shaderStatus.kind === "active" && shaderStatus.preset === shaderPreset);

  useEffect(() => {
    // Figures measured for one preset say nothing about the next.
    setShaderStats(null);
  }, [shaderPreset, streamRevision]);

  useEffect(() => {
    // Another episode, or a reload after an error, gets its own intro.
    setPlaybackSeconds(0);
    setIntroSkipped(false);
  }, [streamRevision]);

  useEffect(() => {
    if (!playUrl) return;
    const video = videoRef.current;
    if (!video) return;

    const sync = () => {
      setPlaybackSeconds(Number.isFinite(video.currentTime) ? video.currentTime : 0);
    };
    sync();
    video.addEventListener("timeupdate", sync);
    video.addEventListener("seeked", sync);
    video.addEventListener("loadedmetadata", sync);
    return () => {
      video.removeEventListener("timeupdate", sync);
      video.removeEventListener("seeked", sync);
      video.removeEventListener("loadedmetadata", sync);
    };
  }, [playUrl, streamRevision, videoRef]);

  useEffect(() => {
    // Keep subtitles off until the user picks one (or playback starts and we
    // optionally enable the default). Auto-enabling at attach time races the
    // subtitle CDN warm against the first video segments.
    if (!subtitleTracks?.length) {
      setActiveSubtitleLabel(null);
      return;
    }
    setActiveSubtitleLabel(null);
  }, [subtitleTracks, streamRevision]);

  // Enable default subtitles after playback starts — do not wrap onPlaying
  // (unstable inline handlers remount HlsVideo and flicker on cursor move).
  useEffect(() => {
    if (!playUrl || !subtitleTracks?.length) return;
    const video = videoRef.current;
    if (!video) return;

    const onPlaying = () => {
      setActiveSubtitleLabel((current) => {
        if (current != null) return current;
        return (
          subtitleTracks.find((track) => track.default)?.label ?? subtitleTracks[0]?.label ?? null
        );
      });
    };

    video.addEventListener("playing", onPlaying);
    return () => {
      video.removeEventListener("playing", onPlaying);
    };
  }, [playUrl, streamRevision, subtitleTracks, videoRef]);

  const clearHideControlsTimer = () => {
    if (hideControlsTimerRef.current != null) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!playUrl || playbackError) {
      clearHideControlsTimer();
      setArePlayerControlsVisible(true);
      return;
    }

    const root = shellRef.current;
    if (!root) return;

    const controlsElement = root.querySelector<HTMLElement>(".media-controls");
    if (!controlsElement) {
      clearHideControlsTimer();
      setArePlayerControlsVisible(true);
      return;
    }

    const syncControlsVisibility = () => {
      const visible = controlsElement.hasAttribute("data-visible");
      if (visible) {
        clearHideControlsTimer();
        setArePlayerControlsVisible(true);
        return;
      }
      clearHideControlsTimer();
      hideControlsTimerRef.current = setTimeout(() => {
        hideControlsTimerRef.current = null;
        setArePlayerControlsVisible(false);
      }, 180);
    };

    syncControlsVisibility();
    const observer = new MutationObserver(syncControlsVisibility);
    observer.observe(controlsElement, {
      attributes: true,
      attributeFilter: ["data-visible"],
    });

    return () => {
      clearHideControlsTimer();
      observer.disconnect();
    };
  }, [playUrl, playbackError, streamRevision]);

  useEffect(() => {
    if (!playUrl) return;

    const syncVideoLayout = () => {
      const videoElement = videoRef.current;
      if (!videoElement) return;
      videoElement.style.width = "100%";
      videoElement.style.height = "100%";
      videoElement.style.objectFit = "contain";
    };

    const scheduleSyncVideoLayout = () => {
      requestAnimationFrame(() => {
        syncVideoLayout();
        requestAnimationFrame(syncVideoLayout);
      });
    };

    scheduleSyncVideoLayout();
    window.addEventListener("resize", scheduleSyncVideoLayout);
    document.addEventListener("fullscreenchange", scheduleSyncVideoLayout);

    return () => {
      window.removeEventListener("resize", scheduleSyncVideoLayout);
      document.removeEventListener("fullscreenchange", scheduleSyncVideoLayout);
    };
  }, [playUrl, streamRevision, videoRef]);

  const isPlayerUiActive =
    !playUrl ||
    Boolean(playbackError) ||
    arePlayerControlsVisible ||
    isTopChromeHovered ||
    isSubtitleSelectOpen ||
    isQualitySelectOpen ||
    isShaderSelectOpen ||
    isHostSelectOpen;

  const canOfferIntroSkip =
    Boolean(playUrl) &&
    !playbackError &&
    !introSkipped &&
    !isPartyGuest &&
    playbackSeconds > INTRO_SKIP_VISIBLE_FROM_SECONDS &&
    playbackSeconds < INTRO_SKIP_WINDOW_SECONDS;

  const onSaveComparison = async () => {
    const handle = shaderHandleRef.current;
    if (!handle) return;
    setCaptureMessage("Saving...");
    try {
      const folder = await saveShaderComparison(handle, {
        title: `${displayName} ${currentEpisode}`,
        second: videoRef.current?.currentTime ?? 0,
        strength: shaderStrength,
      });
      // The number shows that a second press did something too.
      captureCountRef.current += 1;
      setCaptureMessage(`Saved #${captureCountRef.current} in ${folder}`);
    } catch (error) {
      setCaptureMessage(`Not saved: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const onSkipIntro = () => {
    const video = videoRef.current;
    if (!video) return;
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
    const target = playbackSeconds + INTRO_SKIP_SECONDS;
    // Never seek onto (or past) the last second: an exact seek to `duration` ends
    // the episode, which is the opposite of what this control is for.
    video.currentTime = duration != null ? Math.min(target, Math.max(0, duration - 1)) : target;
    setIntroSkipped(true);
    setPlaybackSeconds(video.currentTime);
  };

  return (
    <div
      ref={shellRef}
      /* `oa-cue-scope` carries the cue custom properties into `video::cue`. */
      className={cn(
        "oa-cue-scope relative flex flex-1 flex-col min-h-0 h-full w-full bg-black overflow-visible",
        isPartyGuest && "oa-party-guest"
      )}
      style={cueVariables as React.CSSProperties}
    >
      <div className="absolute inset-0 z-0 flex items-center justify-center min-h-0">
        {loadingEpisode && !playUrl ? (
          <div className="flex flex-col items-center gap-3 text-[#B4BBC1]">
            <SpeedLines className="pointer-events-none absolute inset-0 h-full w-full" />
            <span aria-hidden="true" className="oa-sfx">
              {"ゴゴゴゴ".split("").map((sound, index) => (
                <span key={index} style={{ "--oa-i": index } as React.CSSProperties}>
                  {sound}
                </span>
              ))}
            </span>
            <span>
              {transcodeProgress?.active ? transcodeProgress.message : "Loading stream..."}
            </span>
            {transcodeProgress?.active ? (
              <div className="w-[min(26rem,80vw)] pt-1">
                <ProgressLine value={(transcodeProgress.progressPercent ?? 0) / 100} />
                <div className="mt-2 text-center text-[13px]">
                  {transcodeProgress.progressPercent != null
                    ? `${Math.round(transcodeProgress.progressPercent)}%`
                    : "Estimating..."}
                </div>
              </div>
            ) : null}
          </div>
        ) : streamError && !playUrl ? (
          <div className="flex max-w-lg flex-col items-center gap-5 px-6 text-center text-white">
            <span>{streamError}</span>
            <Button type="button" onClick={onRetryStream}>
              Retry
            </Button>
          </div>
        ) : playUrl ? (
          <div className="relative h-full w-full min-h-0">
            <VideoJsReactPlayer
              key={streamRevision}
              videoRef={videoRef}
              src={playUrl}
              forceHls={forceHls}
              subtitleTracks={subtitleTracks}
              activeSubtitleLabel={activeSubtitleLabel}
              className="absolute inset-0 h-full w-full object-contain bg-black"
              onLoadedMetadata={onLoadedMetadata}
              onPause={onPause}
              onEnded={onEnded}
              onPlaying={onPlaying}
              onError={onError}
            />
            {/*
              Sits above the <video> (z-0) and below the player chrome (z-20).
              The canvas is positioned by JS onto the video's letterboxed box and
              is pointer-events-none, so the @videojs controls, their hover
              behaviour and the injected subtitle tracks all keep working.
            */}
            <Anime4kShaderOverlay
              videoRef={videoRef}
              streamRevision={streamRevision}
              preset={shaderPreset}
              strength={shaderStrength}
              handleRef={shaderHandleRef}
              view={shaderView}
              onViewChange={setShaderView}
              onStats={setShaderStats}
              onStatusChange={setShaderStatus}
            />
            {qualityWarning ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-28 z-10 flex justify-center px-4">
                <div className="flex items-center gap-2.5 bg-black/75 px-3.5 py-2 text-[13px] text-white">
                  <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>{qualityWarning}</span>
                </div>
              </div>
            ) : null}
            {/*
              Sits above the control bar (bottom-28 clears it) and above the video
              surface, so it stays reachable while the controls are hidden. The
              skin's own -10s / +10s buttons are two small icon buttons in the
              control bar; this is a labelled action that only exists during the
              opening, which is why it is not forced into that row.
            */}
            {canOfferIntroSkip ? (
              <div className="absolute bottom-28 right-7 z-20">
                <button
                  type="button"
                  data-skip-intro="1"
                  onClick={onSkipIntro}
                  title={`Jump ${String(INTRO_SKIP_SECONDS)} seconds ahead, past the opening`}
                  aria-label={`Skip intro, jump ${String(INTRO_SKIP_SECONDS)} seconds ahead`}
                  className="oa-slant inline-flex h-10 cursor-pointer items-center px-[22px] text-[15px] font-bold text-white outline-none [--oa-slant-border:1.5px_solid_#fff] [--oa-slant-fill-hover:hsl(var(--accent-solid))] [--oa-slant-fill:rgb(0_0_0/0.45)] focus-visible:underline focus-visible:underline-offset-4"
                >
                  Skip intro
                </button>
              </div>
            ) : null}
            {playbackError ? (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 bg-black/85 px-6 text-center">
                <p className="max-w-lg text-white">{playbackError}</p>
                <Button type="button" disabled={loadingEpisode} onClick={onRetryStream}>
                  {loadingEpisode ? <Loader2 className="h-4 w-4 animate-spin" /> : "Reload stream"}
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 px-4 text-center text-[#B4BBC1]">
            <span>Select an episode to play</span>
          </div>
        )}
      </div>

      <div
        className={cn(
          "absolute inset-x-0 top-0 z-20 flex h-[142px] items-start gap-3 bg-gradient-to-b from-black/80 via-black/40 to-transparent pl-4 pr-6 pt-2 text-white transition-opacity duration-200",
          // The gradient is tall so the text stays readable, but it must not take
          // clicks from the picture below the row of controls.
          "pointer-events-none [&>*]:pointer-events-auto",
          // Room for the window buttons, which move up here in a narrow window.
          "max-lg:pr-[150px]",
          isMac && "pl-[92px]",
          isPlayerUiActive ? "opacity-100" : "opacity-0 [&>*]:pointer-events-none"
        )}
        onMouseEnter={() => {
          setIsTopChromeHovered(true);
        }}
        onMouseLeave={() => {
          setIsTopChromeHovered(false);
        }}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onBack}
          aria-label="Back"
          className="h-11 w-11 shrink-0 text-white [--oa-wipe:rgb(255_255_255/0.15)] hover:text-white"
        >
          <ArrowLeft className="!size-5" strokeWidth={1.7} />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col pt-[7px]">
          {showLoading && !hasShowDetails ? (
            <span className="inline-flex items-center gap-2 pt-1.5 text-[#B4BBC1]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              Loading show…
            </span>
          ) : (
            <>
              <strong className="truncate font-display text-xl leading-[1.3]">{displayName}</strong>
              <span className="truncate text-sm text-[#B4BBC1]">
                Episode {currentEpisode}, {isDub ? "dub" : "sub"}
              </span>
            </>
          )}
        </div>
        {showError && !hasShowDetails ? (
          <span
            className="max-w-[200px] shrink-0 truncate pt-3 text-[13px] text-[#FF9AA2]"
            title={showError}
          >
            {showError}
          </span>
        ) : null}

        <div className="flex shrink-0 items-center gap-[26px]">
          {availableHosts && availableHosts.length > 1 && onHostSelect ? (
            <Select
              value={currentHost ?? undefined}
              onValueChange={(value) => {
                onHostSelect(value);
              }}
              onOpenChange={setIsHostSelectOpen}
              /*
               * `!playUrl` alone would lock the picker exactly when it is most
               * needed: a failed first load leaves `playUrl` empty, and Host is
               * the only in-page way to recover onto a source that has the
               * episode. Keep it enabled while there is an error to escape from.
               */
              disabled={loadingEpisode || switchingHost || (!playUrl && !canSwitchHost)}
            >
              <SelectTrigger
                className={watchSelectTriggerClass}
                title="Change streaming host — pick one that carries Italian subtitles"
                data-host-select="trigger"
              >
                {switchingHost ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : null}
                <SelectValue placeholder="Host" />
              </SelectTrigger>
              <SelectContent align="end" className={watchSelectContentClass}>
                {availableHosts.map((host) => (
                  <SelectItem
                    key={host.id}
                    value={host.id}
                    className={watchSelectItemClass}
                    data-host-option={host.id}
                  >
                    <span className="flex flex-col gap-0.5">
                      <span>{host.label}</span>
                      <span data-note className={watchSelectNoteClass}>
                        {host.id === "animeunity"
                          ? "Italian subtitles guaranteed (burned in)"
                          : "Switch source for this episode"}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Select
            value={shaderPreset}
            onValueChange={(value) => setShaderPreset(value as ShaderPresetId)}
            onOpenChange={setIsShaderSelectOpen}
            disabled={!playUrl}
          >
            <SelectTrigger className={watchSelectTriggerClass} title="Upscaling shader (WebGPU)">
              <SelectValue placeholder="Shader">{SHADER_LABELS[shaderPreset]}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end" className={watchSelectContentClass}>
              {SHADER_PRESET_IDS.map((id) => (
                <SelectItem key={id} value={id} className={watchSelectItemClass}>
                  <span className="flex flex-col gap-0.5">
                    <span>{SHADER_LABELS[id]}</span>
                    <span data-note className={watchSelectNoteClass}>
                      {SHADER_PRESETS[id].description}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            type="button"
            aria-pressed={isComparing}
            title="Compare the picture before and after the shader"
            disabled={shaderStatus.kind !== "active"}
            onClick={() =>
              setShaderView((view) => ({
                ...DEFAULT_SHADER_VIEW,
                comparing: !view.comparing,
              }))
            }
            className="h-11 text-sm outline-none focus-visible:underline focus-visible:underline-offset-8 disabled:opacity-50 aria-pressed:text-accent-glow"
          >
            Compare
          </button>
          {streamQualities && streamQualities.length > 1 && onQualitySelect ? (
            <Select
              value={selectedQuality ?? streamQualities[0]?.id}
              onValueChange={onQualitySelect}
              onOpenChange={setIsQualitySelectOpen}
              disabled={loadingEpisode || !playUrl}
            >
              <SelectTrigger className={watchSelectTriggerClass}>
                <SelectValue placeholder="Quality" />
              </SelectTrigger>
              <SelectContent align="end" className={watchSelectContentClass}>
                {streamQualities.map((quality) => (
                  <SelectItem key={quality.id} value={quality.id} className={watchSelectItemClass}>
                    {quality.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {/*
            Always rendered, unlike the old Select which only appeared when the
            source shipped a track. Hosts that burn subtitles into the video
            (AnimeUnity) now get an explanatory panel instead of no control at
            all, which is what made the feature look absent.
          */}
          <SubtitlePanel
            tracks={subtitleTracks ?? []}
            activeLabel={activeSubtitleLabel}
            onSelectTrack={setActiveSubtitleLabel}
            preferences={subtitlePreferences}
            onPreferencesChange={setSubtitlePreferences}
            hardcodedOnly={hardcodedSubtitles}
            disabled={loadingEpisode || !playUrl}
            /* Keeps the control bar from auto-hiding while the panel is open. */
            onOpenChange={setIsSubtitleSelectOpen}
          />
        </div>
      </div>

      <PartyStage
        videoRef={videoRef}
        isPartyEpisode={isPartyEpisode}
        streamKey={`${streamRevision}:${playUrl}`}
        failed={!loadingEpisode && Boolean(playbackError ?? streamError)}
        shaderPreset={shaderPreset}
        onShaderPresetChange={setShaderPreset}
        isShaderReady={isShaderReady}
        isUiVisible={isPlayerUiActive}
        onDrift={onPartyDrift}
      />

      {isComparing ? (
        <div className="absolute bottom-28 left-7 z-20 flex flex-wrap items-center gap-x-5 gap-y-1 bg-black/75 px-4 py-2 text-white">
          {SHADER_ZOOM_LEVELS.map((zoom) => (
            <button
              key={zoom}
              type="button"
              className={shaderToolButtonClass}
              aria-pressed={shaderView.zoom === zoom}
              onClick={() => setShaderView((view) => normalizeShaderView({ ...view, zoom }))}
            >
              {zoom}x
            </button>
          ))}
          <button
            type="button"
            className={shaderToolButtonClass}
            aria-pressed={shaderView.difference}
            title="Gray means unchanged; lighter or darker is what the shader altered"
            onClick={() =>
              setShaderView((view) => ({
                ...view,
                difference: !view.difference,
              }))
            }
          >
            Show changes
          </button>
          {shaderPreset === "artcnn-smart" ? (
            <label className="flex items-center gap-3 text-[13px] text-white/70">
              Line sharpness
              <input
                type="range"
                min={SHADER_STRENGTH.min}
                max={SHADER_STRENGTH.max}
                step={SHADER_STRENGTH.step}
                value={shaderStrength}
                onChange={(event) => setShaderStrength(Number(event.target.value))}
                className="oa-range !w-28"
                style={rangeFill(shaderStrength, SHADER_STRENGTH.min, SHADER_STRENGTH.max)}
              />
            </label>
          ) : null}
          <button
            type="button"
            className={cn(shaderToolButtonClass, "flex items-center gap-1.5")}
            title="Save the source, before and after pictures of this frame"
            onClick={() => void onSaveComparison()}
          >
            <Camera className="h-3.5 w-3.5" />
            Save frame
          </button>
          {captureMessage ? (
            <span className="text-[13px] text-white/70">{captureMessage}</span>
          ) : null}
        </div>
      ) : null}

      {/* Shader status: only rendered when there is something worth telling the
          user (an active pass or a pipeline that could not run). */}
      {playUrl && shaderStatus.kind !== "idle" ? (
        <div
          className={cn(
            "pointer-events-none absolute left-7 z-20 text-[13px] tabular-nums transition-opacity duration-200",
            // Drawn on the picture with no box, so it brings its own contrast.
            "text-white [text-shadow:0_0_4px_#000,0_1px_2px_#000]",
            isPlayerUiActive || isComparing ? "opacity-100" : "opacity-0",
            // Stacked over the comparison tools, clear of the control bar.
            isComparing ? "bottom-40" : "bottom-28"
          )}
        >
          {shaderStatus.kind === "active"
            ? `${SHADER_LABELS[shaderStatus.preset]} · ${shaderStatus.output}${
                shaderStatus.adapter ? ` · ${shaderStatus.adapter}` : ""
              }${shaderStats ? describeShaderCost(shaderStats) : ""}`
            : shaderStatus.kind === "preparing"
              ? `Preparing ${SHADER_LABELS[shaderStatus.preset]}...`
              : `Shader unavailable: ${shaderStatus.reason}`}
        </div>
      ) : null}
    </div>
  );
}
