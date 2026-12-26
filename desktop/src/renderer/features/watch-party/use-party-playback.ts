import { useEffect, useRef, useState } from "react";

import type { PartyMemberStatus } from "@/shared/watch-party/protocol";

import { PlaybackFollower } from "./follower";
import { useWatchParty } from "./party-provider";

/** How often the player is compared with the host's position. */
const TICK_MS = 250;

/** A shader that takes longer than this no longer keeps the others waiting. */
const SHADER_PATIENCE_MS = 45_000;

/** While loading, a guest is only moved when the host is this far away. */
const LOADING_TOLERANCE_S = 5;

interface PartyPlaybackOptions {
  videoRef: React.RefObject<HTMLVideoElement>;
  /** False when this page shows something other than the party's episode. */
  isPartyEpisode: boolean;
  /** Changes whenever the player loads another stream. */
  streamKey: string;
  shaderReady: boolean;
  failed: boolean;
}

/**
 * Ties the watch page's `<video>` to the room.
 *
 * Before the start everybody is held on the same frame. After it, the host's player
 * is simply its own and is reported to the others, while a guest's player follows.
 * Guests never control the host: what a guest's player does is only reported as a
 * status, so a stalled or paused guest cannot stop the room.
 */
export function usePartyPlayback({
  videoRef,
  isPartyEpisode,
  streamKey,
  shaderReady,
  failed,
}: PartyPlaybackOptions): { driftMs: number | null; isPrepared: boolean } {
  const { session, attachPlayer, getStartsInMs, getTarget, playbackChanged, reportStatus } =
    useWatchParty();
  const { role, showSeq, started, shader, hostPresent } = session;
  const isActive = role !== null && isPartyEpisode && session.show !== null;
  const [driftMs, setDriftMs] = useState<number | null>(null);

  /** Once ready for an episode, running out of data is buffering, not loading. */
  const preparedShowSeqRef = useRef<number | null>(null);
  const [preparedShowSeq, setPreparedShowSeq] = useState<number | null>(null);
  const shaderWaitStartedAtRef = useRef(0);
  useEffect(() => {
    shaderWaitStartedAtRef.current = performance.now();
  }, [shader, streamKey]);

  const latest = useRef({ failed, shaderReady });
  latest.current = { failed, shaderReady };

  useEffect(() => {
    if (!isActive) return;
    return () => {
      reportStatus("away", showSeq);
      setDriftMs(null);
    };
  }, [isActive, reportStatus, showSeq]);

  useEffect(() => {
    if (role !== "host") return;
    attachPlayer({
      read: () => {
        const video = videoRef.current;
        // An element that has not loaded says "0:00", which would rewind everybody.
        if (!video || video.readyState < 1) return null;
        const hasData = video.readyState >= 3 && !video.seeking;
        return {
          position: video.currentTime,
          playing: !video.paused && !video.ended && hasData,
          rate: video.playbackRate,
        };
      },
      perform: (action, seconds) => {
        const video = videoRef.current;
        if (!video) return;
        if (action === "pause") video.pause();
        else if (action === "play") void video.play().catch(() => undefined);
        else {
          const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - 1) : Infinity;
          video.currentTime = Math.min(end, Math.max(0, video.currentTime + seconds));
        }
      },
    });
    return () => attachPlayer(null);
  }, [attachPlayer, role, videoRef]);

  useEffect(() => {
    if (!isActive) return;
    const follower = new PlaybackFollower();
    let video: HTMLVideoElement | null = null;
    let startTimer: ReturnType<typeof setTimeout> | undefined;

    const readStatus = (): PartyMemberStatus => {
      if (latest.current.failed) return "error";
      if (shader === null) return "choosing";
      const hasData = video !== null && video.readyState >= 3 && !video.seeking;
      const isShaderDone =
        latest.current.shaderReady ||
        performance.now() - shaderWaitStartedAtRef.current > SHADER_PATIENCE_MS;
      if (preparedShowSeqRef.current === showSeq) {
        return hasData || video?.ended ? "ready" : "buffering";
      }
      if (!hasData || !isShaderDone) return "loading";
      preparedShowSeqRef.current = showSeq;
      setPreparedShowSeq(showSeq);
      // The room is already playing: a host who left the episode and came back.
      if (role === "host" && started && getStartsInMs() <= 0) {
        void video?.play().catch(() => undefined);
      }
      return "ready";
    };

    /** Nobody plays before the common start, nor while still choosing or loading. */
    const mustHold = () => !started || preparedShowSeqRef.current !== showSeq;

    const update = () => {
      if (video !== videoRef.current) attach(videoRef.current);
      reportStatus(readStatus(), showSeq);
      if (!video) return;

      if (role === "host") {
        if (mustHold() && !video.paused) video.pause();
        return;
      }
      // Without a host there is nobody to follow, so the guest gets its controls back.
      if (!hostPresent) {
        follower.release(video);
        return;
      }
      const target = getTarget();
      if (mustHold()) {
        follower.holdAt(
          video,
          target?.position ?? video.currentTime,
          target?.playing ? LOADING_TOLERANCE_S : undefined
        );
        return;
      }
      if (!target) return;
      const drift = follower.follow(video, target);
      setDriftMs(drift === null ? null : Math.round(drift * 1000));
    };

    const onPlay = () => {
      // The player starts by itself once loaded; stop it before anything is heard.
      if (mustHold()) video?.pause();
      else if (role === "host") playbackChanged();
    };
    const onHostChange = () => {
      if (role === "host") playbackChanged();
    };
    const onGuestPause = () => {
      // A media key or the system paused it; the host did not.
      if (role === "guest" && !video?.ended) update();
    };
    const hostEvents = ["playing", "pause", "waiting", "seeking", "seeked", "ratechange"] as const;

    const attach = (next: HTMLVideoElement | null) => {
      video?.removeEventListener("play", onPlay);
      video?.removeEventListener("pause", onGuestPause);
      for (const name of hostEvents) video?.removeEventListener(name, onHostChange);
      video = next;
      video?.addEventListener("play", onPlay);
      video?.addEventListener("pause", onGuestPause);
      for (const name of hostEvents) video?.addEventListener(name, onHostChange);
    };

    update();
    const timer = setInterval(update, TICK_MS);

    const startsInMs = getStartsInMs();
    if (role === "host" && started && startsInMs > 0) {
      startTimer = setTimeout(() => void video?.play().catch(() => undefined), startsInMs);
    }
    return () => {
      clearInterval(timer);
      clearTimeout(startTimer);
      if (role === "guest") follower.release(video);
      attach(null);
    };
  }, [
    getStartsInMs,
    getTarget,
    hostPresent,
    isActive,
    playbackChanged,
    reportStatus,
    role,
    shader,
    showSeq,
    started,
    videoRef,
  ]);

  return { driftMs, isPrepared: preparedShowSeq === showSeq };
}
