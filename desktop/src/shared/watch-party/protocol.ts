import { type StreamProviderName, isStreamProviderName } from "@/shared/stream-providers";

/**
 * Wire protocol for a watch party.
 *
 * Shared by the main process (which relays LAN messages and validates them) and
 * the renderer. Free of React, Electron and Node imports so both sides, and the
 * tests, can use it unchanged.
 *
 * ## State, not events
 *
 * The host sends one kind of playback message, `room`, with everything a guest
 * needs: what is playing, where, and who is here. It is repeated every
 * {@link ROOM_INTERVAL_MS} and sent at once when something changes. A lost message
 * therefore corrects itself with the next one, and somebody who joins late needs no
 * special case.
 *
 * ## Identity, not URLs
 *
 * A party never sends a stream URL. It sends *what* is playing (provider, id,
 * episode) and each peer resolves its own stream. Provider URLs are short-lived and
 * sometimes bound to the address that asked for them.
 */
export const PARTY_PROTOCOL_VERSION = 2;

/** Upper bound on a single message, in characters of JSON. */
export const PARTY_MAX_MESSAGE_CHARS = 16 * 1024;

/** How often each side repeats its state when nothing changes. */
export const ROOM_INTERVAL_MS = 2000;

/** A peer that has been silent for this long is treated as gone. */
export const PEER_TIMEOUT_MS = 12_000;

/** People in a room, host included. */
export const PARTY_MAX_PEOPLE = 8;

const MAX_NAME_CHARS = 32;
const MAX_ID_CHARS = 64;

/** What a party is watching. */
export interface PartyShow {
  /** Provider that issued `providerId`; the id means nothing to any other. */
  provider: StreamProviderName;
  providerId: string;
  /** AniList media id when known, so a guest can match across providers. */
  anilistMediaId: number | null;
  title: string;
  episodeIndex: number;
  mode: "sub" | "dub";
}

export const MEMBER_STATUSES = [
  /** In the room, but the player for this episode is not open yet. */
  "away",
  /** Has not confirmed a shader yet. */
  "choosing",
  /** Stream or shader still loading. */
  "loading",
  "ready",
  /** Was playing and ran out of data. */
  "buffering",
  /** The episode could not be loaded. */
  "error",
] as const;

export type PartyMemberStatus = (typeof MEMBER_STATUSES)[number];

export interface PartyMember {
  id: string;
  name: string;
  isHost: boolean;
  status: PartyMemberStatus;
}

export interface PartyRoomMessage {
  t: "room";
  v: number;
  /** Grows with every message; an older one arriving late is ignored. */
  seq: number;
  show: PartyShow | null;
  /** Grows when the episode changes, so reports about the previous one are ignored. */
  showSeq: number;
  /** False while everybody is still choosing a shader and loading. */
  started: boolean;
  playing: boolean;
  /** Position in seconds at the moment `at`, on the host's clock. */
  position: number;
  at: number;
  /** Playback speed the host chose. */
  rate: number;
  members: PartyMember[];
}

export type PartyRequestAction = "pause" | "play" | "seek";

/** Host -> guest. */
export type PartyHostMessage =
  | PartyRoomMessage
  | { t: "pong"; sentAt: number; hostTime: number }
  | { t: "answer"; id: string; accepted: boolean }
  | { t: "refused"; reason: "full" | "version" }
  | { t: "closed" };

/** Guest -> host. */
export type PartyGuestMessage =
  /** Repeated as a heartbeat; the first one is what joins the room. */
  | {
      t: "member";
      v: number;
      name: string;
      showSeq: number;
      status: PartyMemberStatus;
    }
  | { t: "ping"; sentAt: number }
  /** Asks the host to do something. `seconds` is only used by `seek`. */
  | { t: "request"; id: string; action: PartyRequestAction; seconds: number }
  | { t: "leave" };

export type PartyMessage = PartyHostMessage | PartyGuestMessage;

type Raw = Record<string, unknown>;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPosition(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_ID_CHARS;
}

function isStatus(value: unknown): value is PartyMemberStatus {
  return (MEMBER_STATUSES as readonly unknown[]).includes(value);
}

function cleanName(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_NAME_CHARS) : "";
}

/**
 * Every field is checked because it comes from the network: a malformed `provider`
 * would be handed to the provider layer, and a bad `episodeIndex` would reach the
 * player as `NaN`.
 */
function parseShow(value: unknown): PartyShow | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Raw;
  if (!isStreamProviderName(raw.provider)) return null;
  if (typeof raw.providerId !== "string" || !raw.providerId.trim()) return null;
  if (raw.mode !== "sub" && raw.mode !== "dub") return null;
  if (!isPosition(raw.episodeIndex)) return null;
  const mediaId = raw.anilistMediaId;
  return {
    provider: raw.provider,
    providerId: raw.providerId.trim(),
    anilistMediaId:
      isFiniteNumber(mediaId) && Number.isInteger(mediaId) && mediaId > 0 ? mediaId : null,
    title: typeof raw.title === "string" ? raw.title : "",
    episodeIndex: raw.episodeIndex,
    mode: raw.mode,
  };
}

function parseMembers(value: unknown): PartyMember[] {
  if (!Array.isArray(value)) return [];
  const members: PartyMember[] = [];
  for (const item of value.slice(0, PARTY_MAX_PEOPLE)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Raw;
    if (!isId(raw.id) || !isStatus(raw.status)) continue;
    members.push({
      id: raw.id,
      name: cleanName(raw.name),
      isHost: raw.isHost === true,
      status: raw.status,
    });
  }
  return members;
}

function parseHostMessage(msg: Raw): PartyHostMessage | null {
  switch (msg.t) {
    case "room":
      if (!isFiniteNumber(msg.v) || !isFiniteNumber(msg.seq) || !isFiniteNumber(msg.showSeq)) {
        return null;
      }
      if (!isPosition(msg.position) || !isFiniteNumber(msg.at)) return null;
      return {
        t: "room",
        v: msg.v,
        seq: msg.seq,
        show: parseShow(msg.show),
        showSeq: msg.showSeq,
        started: msg.started === true,
        playing: msg.playing === true,
        position: msg.position,
        at: msg.at,
        rate: isFiniteNumber(msg.rate) && msg.rate >= 0.1 && msg.rate <= 4 ? msg.rate : 1,
        members: parseMembers(msg.members),
      };
    case "pong":
      if (!isFiniteNumber(msg.sentAt) || !isFiniteNumber(msg.hostTime)) return null;
      return { t: "pong", sentAt: msg.sentAt, hostTime: msg.hostTime };
    case "answer":
      return isId(msg.id) ? { t: "answer", id: msg.id, accepted: msg.accepted === true } : null;
    case "refused":
      return { t: "refused", reason: msg.reason === "version" ? "version" : "full" };
    case "closed":
      return { t: "closed" };
    default:
      return null;
  }
}

function parseGuestMessage(msg: Raw): PartyGuestMessage | null {
  switch (msg.t) {
    case "member":
      if (!isFiniteNumber(msg.showSeq) || !isStatus(msg.status)) return null;
      return {
        t: "member",
        v: isFiniteNumber(msg.v) ? msg.v : 0,
        name: cleanName(msg.name),
        showSeq: msg.showSeq,
        status: msg.status,
      };
    case "ping":
      return isFiniteNumber(msg.sentAt) ? { t: "ping", sentAt: msg.sentAt } : null;
    case "request":
      if (!isId(msg.id)) return null;
      if (msg.action !== "pause" && msg.action !== "play" && msg.action !== "seek") return null;
      return {
        t: "request",
        id: msg.id,
        action: msg.action,
        seconds: isFiniteNumber(msg.seconds) ? msg.seconds : 0,
      };
    case "leave":
      return { t: "leave" };
    default:
      return null;
  }
}

/**
 * Parse one message, or return null for anything malformed.
 *
 * Null means "drop it": an unknown type from a newer peer must not end the session.
 * `from` says which side sent it, so a guest can never issue the host's messages.
 */
export function parsePartyMessage(raw: unknown, from: "host"): PartyHostMessage | null;
export function parsePartyMessage(raw: unknown, from: "guest"): PartyGuestMessage | null;
export function parsePartyMessage(raw: unknown, from: "host" | "guest"): PartyMessage | null;
export function parsePartyMessage(raw: unknown, from: "host" | "guest"): PartyMessage | null {
  let value = raw;
  if (typeof raw === "string") {
    if (raw.length > PARTY_MAX_MESSAGE_CHARS) return null;
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  return from === "host" ? parseHostMessage(value as Raw) : parseGuestMessage(value as Raw);
}

/** Same episode of the same show from the same place. */
export function isSameShow(a: PartyShow | null, b: PartyShow | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.provider === b.provider &&
    a.providerId === b.providerId &&
    a.episodeIndex === b.episodeIndex &&
    a.mode === b.mode
  );
}
