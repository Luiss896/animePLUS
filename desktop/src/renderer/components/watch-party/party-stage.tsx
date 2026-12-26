import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { useWatchParty } from "@/renderer/features/watch-party/party-provider";
import { usePartyPlayback } from "@/renderer/features/watch-party/use-party-playback";
import type { ShaderPresetId } from "@/shared/shader-presets";

import { PartyLobby } from "./party-lobby";
import { IncomingRequests, RequestBar } from "./party-requests";

/** The player's shortcuts that play, pause or move, all of which belong to the host. */
const HOST_KEYS = /^( |k|j|l|arrowleft|arrowright|home|end|<|>|[0-9])$/;

interface PartyStageProps {
  videoRef: React.RefObject<HTMLVideoElement>;
  isPartyEpisode: boolean;
  streamKey: string;
  failed: boolean;
  shaderPreset: ShaderPresetId;
  onShaderPresetChange: (preset: ShaderPresetId) => void;
  isShaderReady: boolean;
  isUiVisible: boolean;
  onDrift: (driftMs: number | null) => void;
}

/**
 * Keeps presses away from the player underneath, which reads a quick press anywhere
 * as play/pause. Its listeners are native ones on an ancestor, so React's own
 * `stopPropagation` would come too late.
 */
function useSwallowPresses(): React.RefCallback<HTMLElement> {
  return useCallback((element: HTMLElement | null) => {
    const stop = (event: Event) => event.stopPropagation();
    element?.addEventListener("pointerdown", stop);
    element?.addEventListener("pointerup", stop);
  }, []);
}

/** Everything a watch party puts on top of the player, plus the player's sync. */
export function PartyStage({
  videoRef,
  isPartyEpisode,
  streamKey,
  failed,
  shaderPreset,
  onShaderPresetChange,
  isShaderReady,
  isUiVisible,
  onDrift,
}: PartyStageProps) {
  const { session } = useWatchParty();
  const { role, show, started, hostPresent, requests } = session;
  const { driftMs, isPrepared } = usePartyPlayback({
    videoRef,
    isPartyEpisode,
    streamKey,
    shaderReady: isShaderReady,
    failed,
  });
  const swallowPresses = useSwallowPresses();

  useEffect(() => onDrift(driftMs), [driftMs, onDrift]);

  /*
   * Fullscreen shows only the player's own element, so these layers have to live
   * inside it. It is replaced with every stream, and missing while one loads.
   */
  const [player, setPlayer] = useState<Element | null>(null);
  useEffect(() => {
    setPlayer(videoRef.current?.closest(".oa-videojs-player") ?? null);
  }, [streamKey, videoRef]);

  const isActive = role !== null && isPartyEpisode && show !== null;
  const isLobbyOpen = isActive && hostPresent && !failed && !(started && isPrepared);
  const isLocked = isActive && role === "guest" && hostPresent;

  useEffect(() => {
    if (!isLocked && !isLobbyOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.ctrlKey || event.metaKey || !HOST_KEYS.test(event.key.toLowerCase())) return;
      const isPlayerControl = target?.closest(
        ".media-button--play, .media-button--seek, .media-time-controls"
      );
      const isOwnControl = target?.closest("button, input, textarea, [role=listbox], [role=menu]");
      if (isOwnControl && !isPlayerControl) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isLocked, isLobbyOpen]);

  if (!isActive) return null;

  const layers = (
    <>
      {isLocked && !isLobbyOpen ? (
        /* Under the controls (10): takes the presses meant for play/pause. */
        <div
          ref={swallowPresses}
          data-party-shield
          className="absolute inset-0 z-[1]"
          onDoubleClick={() =>
            player?.querySelector<HTMLElement>(".media-button--fullscreen")?.click()
          }
        />
      ) : null}
      {isLobbyOpen ? (
        <div
          ref={swallowPresses}
          className="absolute inset-0 z-20 flex items-center justify-center bg-black/70"
        >
          <PartyLobby
            isPrepared={isPrepared}
            shaderPreset={shaderPreset}
            onShaderPresetChange={onShaderPresetChange}
          />
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-x-0 top-20 z-20 flex flex-col items-center gap-2">
          <div
            ref={swallowPresses}
            className="pointer-events-auto flex flex-col items-center gap-2"
          >
            {role === "host" ? (
              <IncomingRequests requests={requests} />
            ) : isLocked ? (
              <RequestBar isVisible={isUiVisible} />
            ) : null}
          </div>
        </div>
      )}
    </>
  );
  return player?.isConnected ? (
    createPortal(layers, player)
  ) : (
    <div className="contents">{layers}</div>
  );
}
