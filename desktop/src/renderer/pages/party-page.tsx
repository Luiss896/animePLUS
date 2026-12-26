import { Check, Copy } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";

import { HalftoneImage } from "@/renderer/components/koma/halftone-image";
import { PAGE_CLASS, PageHeader } from "@/renderer/components/page-header";
import { SectionHeading } from "@/renderer/components/section-heading";
import { Button } from "@/renderer/components/ui/button";
import { Input } from "@/renderer/components/ui/input";
import { MemberList } from "@/renderer/components/watch-party/member-list";
import { type PartySession, useWatchParty } from "@/renderer/features/watch-party/party-provider";
import {
  formatRoomCode,
  isCompleteRoomCode,
  normalizeRoomCode,
} from "@/renderer/features/watch-party/room-code";
import { useWelcomeRecentlyWatched } from "@/renderer/hooks/use-welcome-recently-watched";
import { cn } from "@/renderer/lib/utils";
import { PARTY_MAX_PEOPLE } from "@/shared/watch-party/protocol";

/**
 * Watch party page: open or join a room, and see who is in it. Playback belongs to
 * the watch page, so nothing here knows about it.
 *
 * There are two ways to meet. Over the internet the host reads out an eight digit
 * code. On the same network an address and a PIN do the same without leaving it.
 */

type Tone = "muted" | "ok" | "warn";

function describeStatus(session: PartySession): { text: string; tone: Tone } {
  if (session.busy) return { text: "Connecting…", tone: "warn" };
  if (session.role === null) return { text: "Not active", tone: "muted" };
  if (!session.online) return { text: "Connecting…", tone: "warn" };
  if (!session.hostPresent) return { text: "The host is not answering", tone: "warn" };
  return { text: "Connected", tone: "ok" };
}

const TONE_CLASS: Record<Tone, string> = {
  muted: "bg-muted-foreground",
  ok: "bg-accent-glow",
  warn: "bg-foreground animate-pulse",
};

const fieldLabelClass = "flex flex-col gap-[7px] text-sm text-muted-foreground";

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
  const {
    session,
    displayName,
    setDisplayName,
    createRoom,
    joinWithCode,
    joinLan,
    leave,
    openShow,
  } = useWatchParty();
  const [address, setAddress] = useState("");
  const [pin, setPin] = useState("");
  const [code, setCode] = useState("");
  const [nameDraft, setNameDraft] = useState(displayName);

  useEffect(() => {
    setNameDraft(displayName);
  }, [displayName]);

  const status = describeStatus(session);
  const isHost = session.role === "host";
  const isInRoom = session.role !== null;
  const { busy } = session;

  return (
    <div className={cn(PAGE_CLASS, "gap-10")}>
      <PageHeader
        title="Watch party"
        description={`Watch an episode in sync with up to ${PARTY_MAX_PEOPLE - 1} other people who have animePLUS.`}
        action={
          <span className="flex items-center gap-2.5" data-party-status={status.text}>
            <span
              aria-hidden="true"
              className={cn("h-2.5 w-2.5 -skew-x-[9deg]", TONE_CLASS[status.tone])}
            />
            {status.text}
          </span>
        }
      />

      {isInRoom ? null : <PartyPanels />}

      {session.error ? (
        <p role="alert" data-party-error className="max-w-3xl text-destructive">
          {session.error}
        </p>
      ) : null}

      <section className="flex flex-col gap-2">
        <div className="flex items-end gap-3">
          <label className={cn(fieldLabelClass, "w-[340px]")}>
            Your name in the room
            <Input
              value={nameDraft}
              maxLength={32}
              placeholder="How the others will see you"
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

      {isInRoom ? null : (
        <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
          <section className="flex flex-col items-start gap-5 border-t border-border pt-[26px]">
            <div className="flex min-h-[84px] flex-col gap-1.5">
              <SectionHeading title="Over the internet" />
              <p className="text-muted-foreground">
                One person creates the room and reads its 8 digits to the others.
              </p>
            </div>
            <Button
              size="lg"
              className="ml-1"
              data-party-action="create-internet"
              disabled={busy}
              onClick={() => void createRoom("internet")}
            >
              Create room
            </Button>
            <form
              className="flex w-full items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (isCompleteRoomCode(code) && !busy) void joinWithCode(code);
              }}
            >
              <label className={cn(fieldLabelClass, "w-[220px]")}>
                Room code
                <Input
                  data-party-input="code"
                  placeholder="1234 5678"
                  inputMode="numeric"
                  autoComplete="off"
                  value={formatRoomCode(code)}
                  className="font-display text-xl tracking-[0.08em] text-foreground"
                  onChange={(e) => setCode(normalizeRoomCode(e.target.value))}
                />
              </label>
              <Button
                type="submit"
                variant="outline"
                className="h-11"
                data-party-action="join-internet"
                disabled={!isCompleteRoomCode(code) || busy}
              >
                Join
              </Button>
            </form>
            <p className="text-sm text-muted-foreground">
              Messages pass through free public relay servers, encrypted with the code. The video
              never does: everyone loads their own.
            </p>
          </section>

          <section className="flex flex-col items-start gap-5 border-t border-border pt-[26px]">
            <div className="flex min-h-[84px] flex-col gap-1.5">
              <SectionHeading title="Same network" />
              <p className="text-muted-foreground">
                You are all on the same Wi-Fi or router. Nothing travels over the internet.
              </p>
            </div>
            <Button
              size="lg"
              variant="outline"
              data-party-action="create-lan"
              disabled={busy}
              onClick={() => void createRoom("lan")}
            >
              Create room
            </Button>
            <form
              className="flex w-full items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (address.trim() && pin.length === 6 && !busy) void joinLan(address, pin);
              }}
            >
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
                type="submit"
                variant="outline"
                className="h-11"
                data-party-action="join-lan"
                disabled={!address.trim() || pin.length !== 6 || busy}
              >
                Join
              </Button>
            </form>
          </section>
        </div>
      )}

      {busy ? (
        <Button variant="outline" className="self-start" onClick={() => void leave()}>
          Cancel
        </Button>
      ) : null}

      {session.code ? (
        <section className="flex flex-col gap-3">
          <SectionHeading title="Read this code to the others" />
          <div className="flex items-center gap-6">
            <code
              data-party-code={session.code}
              className="select-text font-display text-[56px] leading-tight tracking-[0.08em]"
            >
              {formatRoomCode(session.code)}
            </code>
            <CopyButton label="code" value={formatRoomCode(session.code)} />
          </div>
          <p className="text-sm text-muted-foreground">
            It works until you close the room. More people can join at any time.
          </p>
        </section>
      ) : null}

      {session.lan ? (
        <section className="flex flex-col gap-5">
          <SectionHeading title="Share with the others" />
          <div className="flex flex-wrap gap-x-16 gap-y-6">
            <div className="flex flex-col gap-2">
              <span className="text-sm text-muted-foreground">Address</span>
              {session.lan.addresses.length > 0 ? (
                session.lan.addresses.map((value) => (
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
                <p className="text-muted-foreground">This computer is not on any network.</p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm text-muted-foreground">PIN</span>
              <div className="flex items-center gap-5">
                <code
                  data-party-pin={session.lan.pin}
                  className="select-text font-display text-[28px] leading-tight tracking-[0.15em]"
                >
                  {session.lan.pin}
                </code>
                <CopyButton label="pin" value={session.lan.pin} />
              </div>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            If Windows asks, allow animePLUS on private networks. Nothing leaves your local network.
          </p>
        </section>
      ) : null}

      {isInRoom ? (
        <section className="flex flex-col items-start gap-5 border-t border-border pt-[26px]">
          <SectionHeading
            title="In the room"
            meta={`${session.members.length} of ${PARTY_MAX_PEOPLE}`}
          />
          <MemberList members={session.members} />
          <p>
            {isHost
              ? "Open an episode when you like: it opens for everybody."
              : session.show
                ? `The room is watching ${session.show.title || "an episode"}, episode ${session.show.episodeIndex}.`
                : "When the host opens an episode, it opens here too."}
          </p>
          <div className="flex items-center gap-3">
            {!isHost && session.show ? (
              <Button className="ml-1" data-party-action="open-show" onClick={openShow}>
                Go to the episode
              </Button>
            ) : null}
            <Button variant="outline" data-party-action="leave" onClick={() => void leave()}>
              {isHost ? "Close the room" : "Leave the room"}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
