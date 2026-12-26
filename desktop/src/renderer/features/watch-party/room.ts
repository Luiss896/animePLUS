import {
  PARTY_MAX_PEOPLE,
  PARTY_PROTOCOL_VERSION,
  PEER_TIMEOUT_MS,
  type PartyGuestMessage,
  type PartyHostMessage,
  type PartyMember,
  type PartyMemberStatus,
  type PartyRequestAction,
  type PartyRoomMessage,
  type PartyShow,
  ROOM_INTERVAL_MS,
  isSameShow,
} from "@/shared/watch-party/protocol";

import { HostClock, partyNow } from "./clock";
import type { PlaybackTarget } from "./follower";
import type { GuestTransport, HostTransport } from "./transport";

/** Enough for the start signal to reach everybody before the moment comes. */
const START_DELAY_MS = 1200;

/** Unanswered requests disappear on both sides. */
const REQUEST_LIFETIME_MS = 25_000;
const REQUEST_REPEAT_MS = 3000;
/** How long a guest sees the answer to its request. */
const ANSWER_VISIBLE_MS = 4000;

const JOIN_TIMEOUT_MS = 20_000;

/** The first pings come close together, so positions are right from the start. */
const QUICK_PINGS = 6;
const QUICK_PING_MS = 250;
const PING_MS = 4000;

export interface HostPlayback {
  position: number;
  playing: boolean;
  rate: number;
}

export interface IncomingRequest {
  id: string;
  from: string;
  name: string;
  action: PartyRequestAction;
  seconds: number;
}

export interface SentRequest {
  id: string;
  action: PartyRequestAction;
  seconds: number;
  state: "waiting" | "accepted" | "declined" | "unanswered";
}

/** What the screens need to know, the same for host and guest. */
export interface RoomView {
  /** Whether messages can leave this computer right now. */
  online: boolean;
  /** Guest: the host has been heard from recently. Always true for the host itself. */
  hostPresent: boolean;
  members: PartyMember[];
  show: PartyShow | null;
  showSeq: number;
  started: boolean;
  /** Host only. */
  requests: IncomingRequest[];
  /** Guest only. */
  sentRequest: SentRequest | null;
}

export const EMPTY_ROOM_VIEW: RoomView = {
  online: false,
  hostPresent: false,
  members: [],
  show: null,
  showSeq: 0,
  started: false,
  requests: [],
  sentRequest: null,
};

interface Guest {
  name: string;
  status: PartyMemberStatus;
  lastHeardAt: number;
}

/**
 * The host's side of a room, and the only place that decides anything: what plays,
 * when it starts, who is in, which requests are accepted.
 */
export class HostRoom {
  private transport: HostTransport | null = null;
  private readonly guests = new Map<string, Guest>();
  private online = false;
  private show: PartyShow | null = null;
  private showSeq = 0;
  private started = false;
  private startAt = 0;
  private selfStatus: PartyMemberStatus = "away";
  private requests: Array<IncomingRequest & { receivedAt: number }> = [];
  /** Answers already given, repeated if the guest asks again because one got lost. */
  private readonly answers = new Map<string, boolean>();
  private seq = 0;
  private readonly timer: ReturnType<typeof setInterval>;
  /** Kept while the player reloads, so nobody is sent back to the beginning. */
  private lastPlayback: HostPlayback = { position: 0, playing: false, rate: 1 };

  constructor(
    private readonly selfId: string,
    private name: string,
    private readonly readPlayback: () => HostPlayback | null,
    private readonly onChange: (view: RoomView) => void
  ) {
    this.timer = setInterval(() => {
      this.forgetSilent();
      this.broadcast();
    }, ROOM_INTERVAL_MS);
  }

  attach(transport: HostTransport): void {
    this.transport = transport;
    this.broadcast();
  }

  setOnline(online: boolean): void {
    this.online = online;
    this.changed();
  }

  setName(name: string): void {
    this.name = name;
    this.changed();
  }

  /** Announces an episode. A different one makes everybody get ready again. */
  setShow(show: PartyShow): void {
    if (isSameShow(this.show, show)) {
      this.show = show;
      return;
    }
    this.show = show;
    this.showSeq += 1;
    this.started = false;
    this.selfStatus = "away";
    this.requests = [];
    this.lastPlayback = { position: 0, playing: false, rate: 1 };
    for (const guest of this.guests.values()) guest.status = "away";
    this.changed();
  }

  setSelfStatus(status: PartyMemberStatus): void {
    if (this.selfStatus === status) return;
    this.selfStatus = status;
    this.startWhenReady();
    this.changed();
  }

  /** Starts without waiting for whoever is not ready; they join in when they are. */
  startNow(): void {
    if (this.started || !this.show) return;
    this.started = true;
    this.startAt = partyNow() + START_DELAY_MS;
    this.changed();
  }

  /** Milliseconds until the common start; zero or less once it has passed. */
  startsInMs(): number {
    return this.startAt - partyNow();
  }

  /** Tells the guests at once that the player did something. */
  playbackChanged(): void {
    this.broadcast();
  }

  /** Removes the request and returns it, so the caller can carry it out. */
  answer(id: string, accepted: boolean): IncomingRequest | null {
    const request = this.requests.find((item) => item.id === id);
    if (!request) return null;
    this.requests = this.requests.filter((item) => item !== request);
    this.answers.set(id, accepted);
    this.transport?.send({ t: "answer", id, accepted }, request.from);
    this.changed();
    return request;
  }

  receive(message: PartyGuestMessage, from: string): void {
    if (message.t === "ping") {
      this.transport?.send({ t: "pong", sentAt: message.sentAt, hostTime: partyNow() }, from);
      return;
    }
    if (message.t === "leave") {
      if (this.guests.delete(from)) this.guestsChanged();
      return;
    }
    if (message.t === "member") {
      this.receiveMember(message, from);
      return;
    }

    const guest = this.guests.get(from);
    if (!guest) return;
    const earlierAnswer = this.answers.get(message.id);
    if (earlierAnswer !== undefined) {
      this.transport?.send({ t: "answer", id: message.id, accepted: earlierAnswer }, from);
      return;
    }
    if (this.requests.some((item) => item.id === message.id)) return;
    // One request per person: a new one replaces the one before.
    this.requests = this.requests.filter((item) => item.from !== from);
    this.requests.push({
      id: message.id,
      from,
      name: guest.name,
      action: message.action,
      seconds: message.seconds,
      receivedAt: partyNow(),
    });
    this.changed();
  }

  async close(): Promise<void> {
    clearInterval(this.timer);
    this.transport?.send({ t: "closed" });
    await this.transport?.close();
  }

  private receiveMember(message: Extract<PartyGuestMessage, { t: "member" }>, from: string): void {
    const known = this.guests.get(from);
    if (!known) {
      const refusal =
        message.v !== PARTY_PROTOCOL_VERSION
          ? "version"
          : this.guests.size + 1 >= PARTY_MAX_PEOPLE
            ? "full"
            : null;
      if (refusal) {
        this.transport?.send({ t: "refused", reason: refusal }, from);
        return;
      }
    }
    // A report about the previous episode says nothing about this one.
    const status = message.showSeq === this.showSeq ? message.status : "away";
    this.guests.set(from, { name: message.name, status, lastHeardAt: partyNow() });
    if (known?.status !== status || known.name !== message.name) this.guestsChanged();
  }

  private forgetSilent(): void {
    const now = partyNow();
    let someoneLeft = false;
    for (const [id, guest] of this.guests) {
      if (now - guest.lastHeardAt < PEER_TIMEOUT_MS) continue;
      this.guests.delete(id);
      someoneLeft = true;
    }
    const open = this.requests.filter((item) => now - item.receivedAt < REQUEST_LIFETIME_MS);
    const someExpired = open.length !== this.requests.length;
    this.requests = open;
    if (someoneLeft) this.guestsChanged();
    else if (someExpired) this.changed();
  }

  private guestsChanged(): void {
    this.requests = this.requests.filter((item) => this.guests.has(item.from));
    this.startWhenReady();
    this.changed();
  }

  private startWhenReady(): void {
    if (this.members().every((member) => member.status === "ready")) this.startNow();
  }

  private members(): PartyMember[] {
    return [
      { id: this.selfId, name: this.name, isHost: true, status: this.selfStatus },
      ...Array.from(this.guests, ([id, { name, status }]) => ({ id, name, status, isHost: false })),
    ];
  }

  private changed(): void {
    this.onChange({
      online: this.online,
      hostPresent: true,
      members: this.members(),
      show: this.show,
      showSeq: this.showSeq,
      started: this.started,
      requests: this.requests,
      sentRequest: null,
    });
    this.broadcast();
  }

  private broadcast(): void {
    const playback = this.readPlayback();
    this.lastPlayback = playback ?? { ...this.lastPlayback, playing: false };
    const isStarting = this.started && this.startsInMs() > 0;
    this.seq += 1;
    this.transport?.send({
      t: "room",
      v: PARTY_PROTOCOL_VERSION,
      seq: this.seq,
      show: this.show,
      showSeq: this.showSeq,
      started: this.started,
      playing: isStarting || (this.started && this.lastPlayback.playing),
      position: this.lastPlayback.position,
      at: isStarting ? this.startAt : partyNow(),
      rate: this.lastPlayback.rate,
      members: this.members(),
    });
  }
}

/** A guest's side: reports its own state, mirrors the host's, and can ask for things. */
export class GuestRoom {
  private transport: GuestTransport | null = null;
  private online = false;
  private room: PartyRoomMessage | null = null;
  private hostId: string | null = null;
  private hostHeardAt = 0;
  private status: PartyMemberStatus = "away";
  private statusShowSeq = 0;
  private sentRequest: (SentRequest & { sentAt: number; closedAt: number }) | null = null;
  private readonly clock = new HostClock();
  private pings = 0;
  private lastPingAt = 0;
  private lastReportAt = 0;
  private lastRequestAt = 0;
  private readonly joinStartedAt = partyNow();
  private ended = false;
  private wasHostPresent = false;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    private name: string,
    private readonly onChange: (view: RoomView) => void,
    /** The room is over for this guest; `reason` is meant for the person. */
    private readonly onEnd: (reason: string) => void
  ) {
    this.timer = setInterval(() => this.tick(), QUICK_PING_MS);
  }

  attach(transport: GuestTransport): void {
    this.transport = transport;
    this.report();
  }

  setOnline(online: boolean): void {
    this.online = online;
    if (online) this.report();
    this.changed();
  }

  setName(name: string): void {
    this.name = name;
    this.report();
  }

  setSelfStatus(status: PartyMemberStatus, showSeq: number): void {
    if (this.status === status && this.statusShowSeq === showSeq) return;
    this.status = status;
    this.statusShowSeq = showSeq;
    this.report();
  }

  /** Where the host is now, or null until that is known. */
  target(): PlaybackTarget | null {
    const { room } = this;
    if (!room || !this.clock.isReady || !this.isHostPresent()) return null;
    const elapsedMs = this.clock.now() - room.at;
    return {
      playing: room.playing,
      rate: room.rate,
      position: room.playing
        ? room.position + (Math.max(0, elapsedMs) / 1000) * room.rate
        : room.position,
      startsInMs: room.playing ? Math.max(0, -elapsedMs) : 0,
    };
  }

  request(action: PartyRequestAction, seconds: number): void {
    this.sentRequest = {
      id: crypto.randomUUID(),
      action,
      seconds,
      state: "waiting",
      sentAt: partyNow(),
      closedAt: 0,
    };
    this.sendRequest();
    this.changed();
  }

  receive(message: PartyHostMessage, from: string): void {
    if (this.ended) return;
    switch (message.t) {
      case "refused":
        this.end(
          message.reason === "full"
            ? `The room is full: it holds ${PARTY_MAX_PEOPLE} people.`
            : "You and the host have different versions of animePLUS. Update both and try again."
        );
        return;
      case "closed":
        this.end("The host closed the room.");
        return;
      case "pong":
        this.clock.addSample(message.sentAt, message.hostTime, partyNow());
        return;
      case "answer":
        if (this.sentRequest?.id !== message.id || this.sentRequest.state !== "waiting") return;
        this.closeRequest(message.accepted ? "accepted" : "declined");
        return;
      case "room":
        this.receiveRoom(message, from);
    }
  }

  async close(): Promise<void> {
    this.ended = true;
    clearInterval(this.timer);
    this.transport?.send({ t: "leave" });
    await this.transport?.close();
  }

  private receiveRoom(message: PartyRoomMessage, from: string): void {
    if (message.v !== PARTY_PROTOCOL_VERSION) {
      this.end("You and the host have different versions of animePLUS. Update both and try again.");
      return;
    }
    // Two hosts can only share a code by accident; stay with the first one.
    if (this.hostId !== null && this.hostId !== from && this.isHostPresent()) return;
    if (this.hostId === from && this.room && message.seq <= this.room.seq) return;

    this.hostId = from;
    this.hostHeardAt = partyNow();
    this.room = message;
    this.changed();
  }

  private isHostPresent(): boolean {
    return this.room !== null && partyNow() - this.hostHeardAt < PEER_TIMEOUT_MS;
  }

  private tick(): void {
    const now = partyNow();
    if (!this.room && now - this.joinStartedAt > JOIN_TIMEOUT_MS) {
      this.end(
        this.online
          ? "No room answered. Check the code, and that the host still has the room open."
          : "Could not reach the service that connects the room. Check your internet connection."
      );
      return;
    }
    if (now - this.lastReportAt >= ROOM_INTERVAL_MS) this.report();

    if (
      this.room &&
      now - this.lastPingAt >= (this.pings < QUICK_PINGS ? QUICK_PING_MS : PING_MS)
    ) {
      this.pings += 1;
      this.lastPingAt = now;
      this.transport?.send({ t: "ping", sentAt: now });
    }

    const request = this.sentRequest;
    if (request?.state === "waiting") {
      if (now - request.sentAt > REQUEST_LIFETIME_MS) this.closeRequest("unanswered");
      else if (now - this.lastRequestAt > REQUEST_REPEAT_MS) this.sendRequest();
    } else if (request && now - request.closedAt > ANSWER_VISIBLE_MS) {
      this.sentRequest = null;
      this.changed();
    }

    if (this.isHostPresent() !== this.wasHostPresent) this.changed();
  }

  private closeRequest(state: SentRequest["state"]): void {
    if (!this.sentRequest) return;
    this.sentRequest = { ...this.sentRequest, state, closedAt: partyNow() };
    this.changed();
  }

  private sendRequest(): void {
    if (!this.sentRequest) return;
    const { id, action, seconds } = this.sentRequest;
    this.lastRequestAt = partyNow();
    this.transport?.send({ t: "request", id, action, seconds });
  }

  private report(): void {
    this.lastReportAt = partyNow();
    this.transport?.send({
      t: "member",
      v: PARTY_PROTOCOL_VERSION,
      name: this.name,
      showSeq: this.statusShowSeq,
      status: this.status,
    });
  }

  private end(reason: string): void {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.timer);
    this.onEnd(reason);
  }

  private changed(): void {
    if (this.ended) return;
    this.wasHostPresent = this.isHostPresent();
    this.onChange({
      online: this.online,
      hostPresent: this.wasHostPresent,
      members: this.room?.members ?? [],
      show: this.room?.show ?? null,
      showSeq: this.room?.showSeq ?? 0,
      started: this.room?.started ?? false,
      requests: [],
      sentRequest: this.sentRequest,
    });
  }
}
