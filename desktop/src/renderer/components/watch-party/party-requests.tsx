import { Check, X } from "lucide-react";
import React from "react";

import { Button } from "@/renderer/components/ui/button";
import { useWatchParty } from "@/renderer/features/watch-party/party-provider";
import type { IncomingRequest, SentRequest } from "@/renderer/features/watch-party/room";
import type { PartyRequestAction } from "@/shared/watch-party/protocol";

/* On the picture, whatever the theme: dark ground, white text. */
const stripClass = "flex items-center gap-4 rounded bg-black/80 py-2 pl-5 pr-3 text-white";
const quietButtonClass =
  "h-9 px-3 text-sm text-white [--oa-wipe:rgb(255_255_255/0.15)] hover:text-white";

function describeRequest({ action, seconds }: { action: PartyRequestAction; seconds: number }) {
  if (action === "pause") return "pause";
  if (action === "play") return "resume";
  return seconds < 0 ? `go back ${-seconds} seconds` : `skip ${seconds} seconds`;
}

/** Host: what the guests are asking for. */
export function IncomingRequests({ requests }: { requests: IncomingRequest[] }) {
  const { answerRequest } = useWatchParty();
  return (
    <>
      {requests.map((request) => (
        <div
          key={request.id}
          role="alert"
          data-party-request={request.action}
          className={stripClass}
        >
          <span>
            <strong className="font-bold">{request.name}</strong> asks to {describeRequest(request)}
          </span>
          <span className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              data-party-action="accept-request"
              onClick={() => answerRequest(request.id, true)}
            >
              <Check /> Accept
            </Button>
            <Button
              type="button"
              variant="ghost"
              className={quietButtonClass}
              data-party-action="decline-request"
              onClick={() => answerRequest(request.id, false)}
            >
              <X /> Decline
            </Button>
          </span>
        </div>
      ))}
    </>
  );
}

const SENT_TEXT: Record<SentRequest["state"], string> = {
  waiting: "Waiting for the host…",
  accepted: "The host accepted.",
  declined: "The host said no.",
  unanswered: "The host did not answer.",
};

/** Guest: ask the host, and see what came of it. */
export function RequestBar({ isVisible }: { isVisible: boolean }) {
  const { session, getTarget, sendRequest } = useWatchParty();
  const { sentRequest } = session;

  if (sentRequest) {
    return (
      <div role="status" data-party-sent={sentRequest.state} className={`${stripClass} pr-5`}>
        You asked to {describeRequest(sentRequest)}. {SENT_TEXT[sentRequest.state]}
      </div>
    );
  }
  if (!isVisible) return null;

  const ask = (label: string, action: PartyRequestAction, seconds?: number) => (
    <Button
      type="button"
      variant="ghost"
      className={quietButtonClass}
      data-party-ask={seconds === undefined ? action : `${action}:${seconds}`}
      onClick={() => sendRequest(action, seconds)}
    >
      {label}
    </Button>
  );
  return (
    <div className={stripClass}>
      <span className="text-sm text-white/70">Ask the host to</span>
      <span className="flex items-center">
        {getTarget()?.playing ? ask("Pause", "pause") : ask("Resume", "play")}
        {ask("Back 30 s", "seek", -30)}
        {ask("Back 10 s", "seek", -10)}
        {ask("Skip 10 s", "seek", 10)}
      </span>
    </div>
  );
}
