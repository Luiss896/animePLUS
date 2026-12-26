import { LogOut, PartyPopper, Wifi, WifiOff } from "lucide-react";
import React from "react";

import { Button } from "@/renderer/components/ui/button";
import { cn } from "@/renderer/lib/utils";

import { useWatchParty } from "@/renderer/features/watch-party/party-provider";

/**
 * Slim party strip above the player.
 *
 * Shown only while a session is active, and deliberately quiet: it reports who is
 * on the other end and whether the link is healthy, and gets out of the way. The
 * guest is told plainly that it is not driving, because the player's own controls
 * still work locally and would otherwise look broken when a seek is undone by the
 * next heartbeat.
 */
export function PartyStatusBar({ driftMs }: { driftMs?: number }) {
  const { session, actions } = useWatchParty();

  if (session.role === null) return null;

  const isHost = session.role === "host";
  const connected = session.status === "connected" && (isHost ? session.guestConnected : true);

  const driftLabel =
    !isHost && driftMs != null && Number.isFinite(driftMs)
      ? `${driftMs > 0 ? "+" : ""}${Math.round(driftMs)} ms`
      : null;

  return (
    <div
      data-party-bar={session.role}
      className="flex h-10 shrink-0 items-center gap-4 bg-background px-5 text-sm"
    >
      <span className="flex items-center gap-1.5 font-bold">
        <PartyPopper className="h-3.5 w-3.5" />
        Watch party
      </span>
      <span className="text-muted-foreground">{isHost ? "Host" : "Guest"}</span>

      <span
        className={cn(
          "flex items-center gap-1",
          connected ? "text-accent-glow" : "text-muted-foreground"
        )}
      >
        {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
        {connected
          ? session.peerName
            ? `with ${session.peerName}`
            : "connected"
          : session.status === "connecting"
            ? "connecting…"
            : isHost
              ? "waiting for a guest"
              : "waiting for the host"}
      </span>

      {isHost && session.latencyMs != null ? (
        <span className="text-muted-foreground" data-party-bar-latency={session.latencyMs}>
          {session.latencyMs} ms
        </span>
      ) : null}

      {driftLabel ? (
        <span className="text-muted-foreground" data-party-bar-drift={Math.round(driftMs ?? 0)}>
          drift {driftLabel}
        </span>
      ) : null}

      <span className="ml-auto flex items-center gap-2">
        {!isHost ? (
          <span className="text-muted-foreground">Only the host controls playback</span>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="h-8 px-2"
          data-party-bar-leave
          onClick={() => void actions.leave()}
        >
          <LogOut className="mr-1 h-3 w-3" /> Leave
        </Button>
      </span>
    </div>
  );
}
