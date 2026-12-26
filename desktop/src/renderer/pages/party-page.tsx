import { Check, Copy } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";

import { HalftoneImage } from "@/renderer/components/koma/halftone-image";
import { PAGE_CLASS, PageHeader } from "@/renderer/components/page-header";
import { Button } from "@/renderer/components/ui/button";
import { Input } from "@/renderer/components/ui/input";
import { Textarea } from "@/renderer/components/ui/textarea";
import { SectionHeading } from "@/renderer/components/section-heading";
import { useWatchParty } from "@/renderer/features/watch-party/party-provider";
import { useWelcomeRecentlyWatched } from "@/renderer/hooks/use-welcome-recently-watched";
import { cn } from "@/renderer/lib/utils";

/**
 * Watch party page.
 *
 * Setup only: create or join a room, and presence. The player is driven from the
 * watch page, which is where a `<video>` exists — this page never needs to know
 * about playback.
 *
 * Two transports, and the difference the user sees is how the two sides find each
 * other. On the same network the host simply reads out an address and a PIN. Over
 * the internet there is no address to read: the host and guest exchange two codes,
 * which is the cost of not running a signalling server.
 */

type Tone = "muted" | "ok" | "warn" | "bad";

function statusLabel(state: string): { text: string; tone: Tone } {
  switch (state) {
    case "listening":
      return { text: "Waiting for the other person", tone: "warn" };
    case "connecting":
      return { text: "Connecting…", tone: "warn" };
    case "connected":
      return { text: "Connected", tone: "ok" };
    case "closed":
      return { text: "Disconnected", tone: "bad" };
    case "error":
      return { text: "Error", tone: "bad" };
    default:
      return { text: "Not active", tone: "muted" };
  }
}

const TONE_CLASS: Record<Tone, string> = {
  muted: "bg-muted-foreground",
  ok: "bg-accent-glow",
  warn: "bg-foreground animate-pulse",
  bad: "bg-destructive",
};

const fieldLabelClass = "flex flex-col gap-[7px] text-sm text-muted-foreground";
const codeClass = "font-mono text-[13px] leading-relaxed";

/** Three panels from what you watched last, as the page's opening picture. */
function PartyPanels() {
  const { recentlyWatched } = useWelcomeRecentlyWatched();
  const images = recentlyWatched
    .map((entry) => entry.episode.thumbnail)
    .filter((src): src is string => Boolean(src))
    .slice(0, 3);
  if (images.length < 3) return null;

  return (
    <div aria-hidden="true" className="flex h-[180px]">
      {images.map((src, index) => {
        const left = index === 0 ? 0 : 30;
        const right = index === images.length - 1 ? 0 : 30;
        return (
          <div
            key={`${index}-${src}`}
            className="group/koma relative flex-1 bg-paper"
            style={{
              marginLeft: index === 0 ? 0 : -20,
              flexGrow: index === 1 ? 1.25 : 1,
              clipPath: `polygon(${left}px 0, 100% 0, calc(100% - ${right}px) 100%, 0 100%)`,
            }}
          >
            <HalftoneImage src={src} />
          </div>
        );
      })}
    </div>
  );
}

/** Copy button with a short confirmation, shared by every code on the page. */
function CopyButton({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard can be unavailable; the code is selectable on screen anyway.
    }
  }, [value]);
  return (
    <Button type="button" variant="outline" onClick={() => void copy()} data-party-copy={label}>
      {copied ? <Check className="text-accent-glow" /> : <Copy />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

export function PartyPage() {
  const { session, actions, displayName, setDisplayName } = useWatchParty();
  const [address, setAddress] = useState("");
  const [pin, setPin] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [answerInput, setAnswerInput] = useState("");
  const [nameDraft, setNameDraft] = useState(displayName);

  useEffect(() => {
    setNameDraft(displayName);
  }, [displayName]);

  const status = statusLabel(session.status);
  const isHost = session.role === "host";
  const active = session.role !== null;
  const overInternet = session.transportKind === "webrtc";
  const busy = session.status === "connecting";

  return (
    <div className={cn(PAGE_CLASS, "gap-10")}>
      <PageHeader
        title="Watch party"
        description="Watch an episode in sync with someone else who has animePLUS."
        action={
          <span className="flex items-center gap-2.5" data-party-status={session.status}>
            <span
              aria-hidden="true"
              className={cn("h-2.5 w-2.5 -skew-x-[9deg]", TONE_CLASS[status.tone])}
            />
            {status.text}
          </span>
        }
      />

      {active ? null : <PartyPanels />}

      {/*
        Neutral, not red: the session is still trying. The guest sees this while the
        host has not pasted the answer code yet, which used to be reported as a
        failure it had not suffered.
      */}
      {session.notice ? (
        <p data-party-notice className="flex gap-3.5">
          <span aria-hidden="true" className="oa-mark shrink-0" />
          {session.notice}
        </p>
      ) : null}

      {session.error ? (
        <div data-party-error className="flex max-w-3xl flex-col gap-2 text-destructive">
          <span>{session.error}</span>
          {/*
            Shown because a failed peer connection has two very different causes and
            the counts tell them apart: no `srflx` means no public address was found,
            so nothing outside this network can ever connect; plenty of `srflx` with a
            failure means the networks refuse the direct path.
          */}
          {session.diagnostics ? (
            <span className="font-mono text-sm text-muted-foreground" data-party-diagnostics>
              candidates: {session.diagnostics.hostCandidates} host,{" "}
              {session.diagnostics.srflxCandidates} public, {session.diagnostics.relayCandidates}{" "}
              relay · ICE: {session.diagnostics.iceState} · peer:{" "}
              {session.diagnostics.connectionState}
            </span>
          ) : null}
          <span className="text-sm text-muted-foreground">
            Try again and exchange the two codes quickly — the connection attempt gives up after
            about a minute. If it keeps failing, use same-network mode.
          </span>
        </div>
      ) : null}

      <section className="flex flex-col gap-2">
        <div className="flex items-end gap-3">
          <label className={cn(fieldLabelClass, "w-[340px]")}>
            Your name in the room
            <Input
              value={nameDraft}
              maxLength={32}
              placeholder="How the other person will see you"
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => setDisplayName(nameDraft)}
              className="text-foreground"
            />
          </label>
          <Button variant="outline" className="h-11" onClick={() => setDisplayName(nameDraft)}>
            Save
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">Your account name is never used.</p>
      </section>

      {!active ? (
        <>
          <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
            <section className="flex flex-col items-start gap-5 border-t border-border pt-[26px]">
              <div className="flex min-h-[84px] flex-col gap-1.5">
                <SectionHeading title="Same network" />
                <p className="text-muted-foreground">
                  You are on the same Wi-Fi or router. Nothing travels over the internet.
                </p>
              </div>
              <Button
                size="lg"
                className="ml-1"
                data-party-action="create-lan"
                disabled={busy}
                onClick={() => void actions.startHost("lan")}
              >
                Create room
              </Button>
              <div className="flex w-full items-end gap-3">
                <label className={cn(fieldLabelClass, "min-w-0 flex-1")}>
                  Address
                  <Input
                    data-party-input="address"
                    placeholder="192.168.0.10:54321"
                    value={address}
                    className="text-foreground"
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </label>
                <label className={cn(fieldLabelClass, "w-[120px]")}>
                  PIN
                  <Input
                    data-party-input="pin"
                    placeholder="6 digits"
                    value={pin}
                    inputMode="numeric"
                    maxLength={6}
                    className="text-foreground"
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                  />
                </label>
                <Button
                  variant="outline"
                  className="h-11"
                  data-party-action="join-lan"
                  disabled={!address.trim() || pin.length !== 6 || busy}
                  onClick={() => void actions.joinLan(address, pin)}
                >
                  Join
                </Button>
              </div>
            </section>

            <section className="flex flex-col items-start gap-5 border-t border-border pt-[26px]">
              <div className="flex min-h-[84px] flex-col gap-1.5">
                <SectionHeading title="Over the internet" />
                <p className="text-muted-foreground">
                  The other person is elsewhere. You exchange two codes, and the connection runs
                  directly between the two computers.
                </p>
              </div>
              <Button
                size="lg"
                className="ml-1"
                data-party-action="create-wrtc"
                disabled={busy}
                onClick={() => void actions.startHost("webrtc")}
              >
                Create invite
              </Button>
              <div className="flex w-full items-end gap-3">
                <label className={cn(fieldLabelClass, "min-w-0 flex-1")}>
                  Invite code
                  <Textarea
                    data-party-input="invite"
                    placeholder="APW1:…"
                    value={inviteInput}
                    rows={1}
                    className={cn(codeClass, "h-11 min-h-[44px] resize-none text-foreground")}
                    onChange={(e) => setInviteInput(e.target.value)}
                  />
                </label>
                <Button
                  variant="outline"
                  className="h-11"
                  data-party-action="join-wrtc"
                  disabled={!inviteInput.trim() || busy}
                  onClick={() => void actions.joinWithCode(inviteInput)}
                >
                  Join
                </Button>
              </div>
            </section>
          </div>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Over a direct connection, some corporate networks or very restrictive NATs can block the
            link. If that happens, use same-network mode.
          </p>
        </>
      ) : null}

      {/* Host, internet: hand out the invite, take back the answer. */}
      {isHost && overInternet && session.inviteCode ? (
        <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
          <section className="flex flex-col items-start gap-4">
            <SectionHeading title="1. Send this code" />
            <Textarea
              readOnly
              data-party-invite
              aria-label="Invite code"
              value={session.inviteCode}
              rows={5}
              className={codeClass}
              onFocus={(e) => e.currentTarget.select()}
            />
            <CopyButton label="invite" value={session.inviteCode} />
            <p className="text-sm text-muted-foreground">
              Send it over WhatsApp, Discord, anywhere. It is valid for this session only.
            </p>
          </section>

          <section className="flex flex-col items-start gap-4">
            <SectionHeading title="2. Paste their reply" />
            <Textarea
              data-party-input="answer"
              aria-label="Answer code"
              placeholder="APW1A:…"
              value={answerInput}
              rows={5}
              className={codeClass}
              onChange={(e) => setAnswerInput(e.target.value)}
            />
            <Button
              className="ml-1"
              data-party-action="accept-answer"
              disabled={!answerInput.trim() || busy}
              onClick={() => void actions.acceptAnswerCode(answerInput)}
            >
              Connect
            </Button>
          </section>
        </div>
      ) : null}

      {/* Guest, internet: send the answer back. */}
      {!isHost && overInternet && session.answerCode ? (
        <section className="flex max-w-3xl flex-col items-start gap-4">
          <SectionHeading title="Send this answer code back" />
          <Textarea
            readOnly
            data-party-answer
            aria-label="Answer code"
            value={session.answerCode}
            rows={5}
            className={codeClass}
            onFocus={(e) => e.currentTarget.select()}
          />
          <CopyButton label="answer" value={session.answerCode} />
          <p className="text-sm text-muted-foreground">
            The host pastes it to complete the connection.
          </p>
        </section>
      ) : null}

      {/* Host, LAN: address and PIN. */}
      {isHost && !overInternet && session.hostInfo ? (
        <section className="flex flex-col gap-5">
          <SectionHeading title="Share with the other person" />
          <div className="flex flex-wrap gap-x-16 gap-y-6">
            <div className="flex flex-col gap-2">
              <span className="text-sm text-muted-foreground">Address</span>
              {session.hostInfo.addresses.length > 0 ? (
                session.hostInfo.addresses.map((value) => (
                  <div key={value} className="flex items-center gap-5">
                    <code
                      data-party-address={value}
                      className="select-text font-display text-[28px] leading-tight"
                    >
                      {value}
                    </code>
                    <CopyButton label={value} value={value} />
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground">
                  No network address found. Are you both on the same network?
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm text-muted-foreground">PIN</span>
              <div className="flex items-center gap-5">
                <code
                  data-party-pin={session.hostInfo.pin}
                  className="select-text font-display text-[28px] leading-tight tracking-[0.15em]"
                >
                  {session.hostInfo.pin}
                </code>
                <CopyButton label="pin" value={session.hostInfo.pin} />
              </div>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">Nothing leaves your local network.</p>
        </section>
      ) : null}

      {active ? (
        <section className="flex flex-col items-start gap-5 border-t border-border pt-[26px]">
          <SectionHeading title="In the room" />
          <ul className="flex flex-col gap-2.5">
            <li className="flex items-center gap-3">
              <span aria-hidden="true" className="h-2.5 w-2.5 -skew-x-[9deg] bg-accent-glow" />
              <strong className="font-bold">{displayName}</strong>
              <span className="text-muted-foreground">
                {isHost ? "host" : "guest"}, {overInternet ? "internet" : "local network"}
              </span>
            </li>
            <li data-party-peer={session.peerName ?? ""} className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className={cn(
                  "h-2.5 w-2.5 -skew-x-[9deg]",
                  session.peerName ? "bg-accent-glow" : "bg-input"
                )}
              />
              {session.peerName ? (
                <>
                  <strong className="font-bold">{session.peerName}</strong>
                  <span className="text-muted-foreground">
                    {isHost ? "guest" : "host"}
                    {isHost && session.guestBuffering ? ", buffering" : ""}
                  </span>
                </>
              ) : (
                <span className="text-muted-foreground">
                  {isHost
                    ? overInternet
                      ? "Waiting for their reply"
                      : "No guest connected"
                    : "Waiting for the host"}
                </span>
              )}
            </li>
          </ul>

          <p>
            Open an episode: the host picks what to watch and the other person follows
            automatically.
          </p>

          <div className="flex flex-col gap-1 text-sm text-muted-foreground">
            {isHost && session.latencyMs != null ? (
              <p data-party-latency={session.latencyMs}>Latency: {session.latencyMs} ms</p>
            ) : null}
            {!isHost && session.lastHeartbeatAt ? <p>In contact with the host.</p> : null}
            {/*
              Always visible over the internet, not only on failure: it is the one
              piece of information that distinguishes "no public address was found"
              from "the networks refuse the direct path", and the user can read it
              out without waiting for something to break.
            */}
            {overInternet && session.diagnostics ? (
              <p className="font-mono text-[13px]" data-party-diagnostics>
                candidates: {session.diagnostics.hostCandidates} host,{" "}
                {session.diagnostics.srflxCandidates} public, {session.diagnostics.relayCandidates}{" "}
                relay · ICE: {session.diagnostics.iceState} · peer:{" "}
                {session.diagnostics.connectionState}
              </p>
            ) : null}
          </div>

          <Button variant="outline" data-party-action="leave" onClick={() => void actions.leave()}>
            Leave the room
          </Button>
        </section>
      ) : null}
    </div>
  );
}
