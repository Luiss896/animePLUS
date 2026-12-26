import { LogOut, PartyPopper, Wifi, WifiOff } from "lucide-react";
import React from "react";

import { Button } from "@/renderer/components/ui/button";
import { useWatchParty } from "@/renderer/features/watch-party/party-provider";
import { formatRoomCode } from "@/renderer/features/watch-party/room-code";
import { cn } from "@/renderer/lib/utils";

interface PartyStatusBarProps {
  driftMs: number | null;
  isPartyEpisode: boolean;
}

/** Slim strip above the player: who is here, whether the link works, how to leave. */
export function PartyStatusBar({ driftMs, isPartyEpisode }: PartyStatusBarProps) {
  const { session, leave, openShow } = useWatchParty();
  if (session.role === null) return null;

  const isHost = session.role === "host";
  const isConnected = session.online && session.hostPresent;
  /** The guests for the host, the host for a guest. */
  const names = session.members
    .filter((member) => member.isHost !== isHost)
    .map((member) => member.name);
  const buffering = session.started
    ? session.members.filter((member) => member.status === "buffering")
    : [];

  return (
    <div
      data-party-bar={session.role}
      className="flex h-10 shrink-0 items-center gap-4 bg-background px-5 text-sm"
    >
      <span className="flex items-center gap-1.5 font-bold">
        <PartyPopper className="h-3.5 w-3.5" />
        Watch party
      </span>
      <span
        className={cn(
          "flex min-w-0 items-center gap-1.5",
          isConnected ? "text-accent-glow" : "text-muted-foreground"
        )}
      >
        {isConnected ? (
          <Wifi className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="truncate">
          {!isConnected
            ? isHost || !session.online
              ? "Connecting…"
              : "The host is not answering. You have the controls until they are back."
            : isHost
              ? names.length > 0
                ? `with ${names.join(", ")}`
                : "nobody else yet"
              : `${names[0] ?? "The host"} controls the player`}
        </span>
      </span>
      {session.code ? (
        <span className="whitespace-nowrap text-muted-foreground">
          Code <span className="tabular-nums text-foreground">{formatRoomCode(session.code)}</span>
        </span>
      ) : null}
      {buffering.length > 0 ? (
        <span className="truncate text-muted-foreground">
          {buffering.map((member) => member.name).join(", ")} buffering
        </span>
      ) : null}
      {!isHost && isPartyEpisode && driftMs !== null ? (
        <span
          className="whitespace-nowrap tabular-nums text-muted-foreground"
          title="Distance from the host's picture"
          data-party-drift={driftMs}
        >
          {Math.abs(driftMs) >= 1000 ? "Catching up…" : `${driftMs > 0 ? "+" : ""}${driftMs} ms`}
        </span>
      ) : null}

      <span className="ml-auto flex items-center gap-2">
        {!isHost && !isPartyEpisode && session.show ? (
          <Button variant="ghost" size="sm" className="h-8 px-2" onClick={openShow}>
            Back to the party
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="h-8 px-2"
          data-party-bar-leave
          onClick={() => void leave()}
        >
          <LogOut /> {isHost ? "Close room" : "Leave"}
        </Button>
      </span>
    </div>
  );
}
