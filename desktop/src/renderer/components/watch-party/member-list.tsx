import React from "react";

import { cn } from "@/renderer/lib/utils";
import type { PartyMember, PartyMemberStatus } from "@/shared/watch-party/protocol";

const STATUS_TEXT: Record<PartyMemberStatus, string> = {
  away: "not in the episode",
  choosing: "choosing a shader",
  loading: "loading",
  ready: "ready",
  buffering: "buffering",
  error: "cannot load this episode",
};

/** Who is in the room and how each of them is doing. */
export function MemberList({ members }: { members: PartyMember[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {members.map((member) => (
        <li key={member.id} data-party-member={member.status} className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={cn(
              "h-2.5 w-2.5 shrink-0 -skew-x-[9deg]",
              member.status === "ready"
                ? "bg-accent-glow"
                : member.status === "error"
                  ? "bg-destructive"
                  : "bg-input"
            )}
          />
          <strong className="truncate font-bold">{member.name}</strong>
          <span className="whitespace-nowrap text-muted-foreground">
            {member.isHost ? "host, " : ""}
            {STATUS_TEXT[member.status]}
          </span>
        </li>
      ))}
    </ul>
  );
}
