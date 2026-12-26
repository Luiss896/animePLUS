import crypto from "node:crypto";
import http from "node:http";
import type { ServerResponse } from "node:http";

import {
  PARTY_MAX_MESSAGE_CHARS,
  PARTY_MAX_PEOPLE,
  type PartyMessage,
  parsePartyMessage,
} from "@/shared/watch-party/protocol";

import { listLanAddresses } from "./lan-address";

/**
 * LAN transport for a watch party.
 *
 * The host listens on the local network and the guests dial it. Host to guests is
 * Server-Sent Events, guests to host is a POST per message: it needs no dependency
 * (Node has no built-in WebSocket *server*).
 *
 * There is no discovery and no central service: the host shows an address and a
 * PIN, and the guests type them in. Nothing leaves the local network.
 */

export interface PartyHostInfo {
  pin: string;
  /** Every dialable `address:port`, best first. */
  addresses: string[];
}

interface Sink {
  onMessage: (message: PartyMessage, from: string) => void;
  onOnline: (online: boolean) => void;
  onFailed: (reason: string) => void;
}

interface HostState {
  server: http.Server;
  pin: string;
  /** Open event streams, by guest. */
  guests: Map<string, ServerResponse>;
  wrongPins: Map<string, { count: number; blockedUntil: number }>;
}

interface GuestState {
  base: string;
  pin: string;
  selfId: string;
  abort: AbortController;
  /** Messages are posted one at a time, so they arrive in the order they were sent. */
  sendQueue: Promise<void>;
}

const HOST_SENDER_ID = "host";
const KEEP_ALIVE_MS = 5000;
/** Three missed keep-alives mean the host is gone, even if the socket looks open. */
const SILENCE_LIMIT_MS = 16_000;
const CONNECT_TIMEOUT_MS = 8000;
const RETRY_MS = 2000;

/**
 * A 6-digit PIN can be enumerated quickly on a local network, so five wrong ones
 * from an address block that address for a while. Only that address: one person
 * mistyping must not lock everybody else out.
 */
const MAX_WRONG_PINS = 5;
const BLOCK_MS = 30_000;

let sink: Sink | null = null;
let host: HostState | null = null;
let guest: GuestState | null = null;

export function setPartySink(next: Sink | null): void {
  sink = next;
}

/** Constant-time compare so a wrong PIN cannot be found one digit at a time. */
function pinMatches(candidate: string, pin: string): boolean {
  const a = Buffer.from(candidate);
  const b = Buffer.from(pin);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size > PARTY_MAX_MESSAGE_CHARS * 4) {
        reject(new Error("party message too large"));
        req.destroy();
      }
    });
    // Joined before decoding: a character can be split across two chunks.
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Start listening for guests.
 *
 * Binds an ephemeral port: a fixed one could collide with whatever else is running,
 * and the PIN, not the port, is what keeps strangers out.
 */
export async function startPartyHost(): Promise<PartyHostInfo> {
  await stopParty();

  const state: HostState = {
    server: http.createServer(),
    pin: String(crypto.randomInt(0, 1_000_000)).padStart(6, "0"),
    guests: new Map(),
    wrongPins: new Map(),
  };
  state.server.on("request", (req: http.IncomingMessage, res: ServerResponse) =>
    handleHostRequest(state, req, res)
  );
  await new Promise<void>((resolve, reject) => {
    state.server.once("error", reject);
    state.server.listen(0, "0.0.0.0", () => {
      state.server.removeListener("error", reject);
      resolve();
    });
  });

  const address = state.server.address();
  if (typeof address !== "object" || address === null) {
    state.server.close();
    throw new Error("Could not open a port on this computer");
  }
  host = state;
  sink?.onOnline(true);
  return {
    pin: state.pin,
    addresses: listLanAddresses().map((entry) => `${entry.address}:${address.port}`),
  };
}

function reject(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, { "Content-Type": "text/plain" }).end(text);
}

function handleHostRequest(state: HostState, req: http.IncomingMessage, res: ServerResponse): void {
  let url: URL;
  try {
    url = new URL(req.url ?? "/", "http://party");
  } catch {
    reject(res, 400, "bad request");
    return;
  }
  const isStream = url.pathname === "/events" && req.method === "GET";
  const isMessage = url.pathname === "/send" && req.method === "POST";
  if (!isStream && !isMessage) {
    reject(res, 404, "not found");
    return;
  }

  const address = req.socket.remoteAddress ?? "";
  const wrong = state.wrongPins.get(address);
  if (wrong && wrong.blockedUntil > Date.now()) {
    reject(res, 429, "too many wrong PINs");
    return;
  }
  if (!pinMatches(url.searchParams.get("pin") ?? "", state.pin)) {
    const count = (wrong?.count ?? 0) + 1;
    const isBlocked = count >= MAX_WRONG_PINS;
    state.wrongPins.set(address, {
      count: isBlocked ? 0 : count,
      blockedUntil: isBlocked ? Date.now() + BLOCK_MS : 0,
    });
    reject(res, 403, "forbidden");
    return;
  }
  state.wrongPins.delete(address);

  const peer = url.searchParams.get("peer") ?? "";
  if (!peer || peer.length > 64) {
    reject(res, 400, "missing peer");
    return;
  }

  if (isStream) {
    // The session says "room is full" politely; this only bounds the sockets.
    if (!state.guests.has(peer) && state.guests.size >= PARTY_MAX_PEOPLE * 2) {
      reject(res, 409, "room is full");
      return;
    }
    openGuestStream(state, peer, req, res);
    return;
  }

  void readBody(req)
    .then((body) => {
      const message = parsePartyMessage(body, "guest");
      if (!message) {
        reject(res, 400, "bad message");
        return;
      }
      if (host === state) sink?.onMessage(message, peer);
      res.writeHead(204).end();
    })
    .catch(() => {
      if (!res.destroyed) reject(res, 413, "too large");
    });
}

function openGuestStream(
  state: HostState,
  peer: string,
  req: http.IncomingMessage,
  res: ServerResponse
): void {
  // A guest that lost its connection comes back before the old one is seen closing.
  state.guests.get(peer)?.end();
  state.guests.set(peer, res);

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write(": animePLUS watch party\n\n");
  const keepAlive = setInterval(() => res.write(": still here\n\n"), KEEP_ALIVE_MS);
  // A write can fail after the guest is gone; the session notices the silence.
  res.on("error", () => undefined);
  req.on("close", () => {
    clearInterval(keepAlive);
    if (state.guests.get(peer) === res) state.guests.delete(peer);
  });
}

function describeRefusal(status: number): string {
  if (status === 403) return "Wrong PIN";
  if (status === 409) return "The room is full";
  if (status === 429) return "Too many wrong PINs. Wait 30 seconds and try again.";
  if (status === 400) return "The host has a different version of animePLUS. Update both.";
  return `The host refused the connection (${status})`;
}

async function openEventStream(
  state: GuestState
): Promise<ReadableStreamDefaultReader<Uint8Array>> {
  // Only the wait for an answer is limited; the stream itself stays open for hours.
  const attempt = new AbortController();
  const stop = () => attempt.abort();
  state.abort.signal.addEventListener("abort", stop);
  const timeout = setTimeout(stop, CONNECT_TIMEOUT_MS);
  try {
    const query = new URLSearchParams({ pin: state.pin, peer: state.selfId });
    const response = await fetch(`${state.base}/events?${query.toString()}`, {
      signal: attempt.signal,
      headers: { Accept: "text/event-stream" },
    });
    if (!response.ok || !response.body) throw new RefusedError(describeRefusal(response.status));
    return response.body.getReader();
  } catch (error: unknown) {
    if (error instanceof RefusedError) throw error;
    throw new Error(
      "No answer from the host. Check the address, that you are on the same network, and that Windows Firewall allows animePLUS on the host's computer."
    );
  } finally {
    clearTimeout(timeout);
  }
}

/** The host answered and said no, as opposed to not answering. */
class RefusedError extends Error {}

/** Passes on every message until the stream ends or goes silent. */
async function readEvents(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    let silence: ReturnType<typeof setTimeout> | undefined;
    const chunk = await Promise.race([
      reader.read(),
      new Promise<null>((resolve) => {
        silence = setTimeout(() => resolve(null), SILENCE_LIMIT_MS);
      }),
    ]).finally(() => clearTimeout(silence));
    if (!chunk || chunk.done) break;

    buffer += decoder.decode(chunk.value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";
    for (const event of events) {
      if (!event.startsWith("data: ")) continue;
      const message = parsePartyMessage(event.slice("data: ".length), "host");
      if (message) sink?.onMessage(message, HOST_SENDER_ID);
    }
  }
  void reader.cancel().catch(() => undefined);
}

async function stayConnected(
  state: GuestState,
  first: ReadableStreamDefaultReader<Uint8Array>
): Promise<void> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = first;
  while (guest === state) {
    if (reader) {
      await readEvents(reader).catch(() => undefined);
      reader = null;
      if (guest === state) sink?.onOnline(false);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    if (guest !== state) return;
    try {
      reader = await openEventStream(state);
      if (guest === state) sink?.onOnline(true);
    } catch (error: unknown) {
      if (guest === state && error instanceof RefusedError) {
        guest = null;
        sink?.onFailed(error.message);
      }
    }
  }
}

/** Resolves once connected; from then on a dropped connection is reopened by itself. */
export async function joinParty(address: string, pin: string, selfId: string): Promise<void> {
  await stopParty();

  const trimmed = address
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  if (!trimmed) throw new Error("Type the host's address first");

  const state: GuestState = {
    base: `http://${trimmed}`,
    pin,
    selfId,
    abort: new AbortController(),
    sendQueue: Promise.resolve(),
  };
  guest = state;
  try {
    const reader = await openEventStream(state);
    if (guest !== state) return;
    sink?.onOnline(true);
    void stayConnected(state, reader);
  } catch (error: unknown) {
    if (guest === state) guest = null;
    throw error;
  }
}

/** Send from whichever side is active. `to` addresses one guest. */
export function sendPartyMessage(message: unknown, to?: string): void {
  if (host) {
    const parsed = parsePartyMessage(message, "host");
    if (!parsed) return;
    const frame = `data: ${JSON.stringify(parsed)}\n\n`;
    for (const [id, client] of host.guests) {
      if (to === undefined || to === id) client.write(frame);
    }
    return;
  }
  const state = guest;
  const parsed = state && parsePartyMessage(message, "guest");
  if (!parsed) return;
  const query = new URLSearchParams({ pin: state.pin, peer: state.selfId });
  // Best effort: everything a guest sends is repeated, except requests, which the
  // person can press again.
  state.sendQueue = state.sendQueue.then(async () => {
    await fetch(`${state.base}/send?${query.toString()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed),
      signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS),
    }).catch(() => undefined);
  });
}

/** Tear down whichever side is active. Safe to call when nothing is running. */
export async function stopParty(): Promise<void> {
  const leaving = guest;
  guest = null;
  if (leaving) {
    // Lets the goodbye out, without waiting for a host that no longer answers.
    await Promise.race([leaving.sendQueue, new Promise((resolve) => setTimeout(resolve, 500))]);
    leaving.abort.abort();
  }

  const closing = host;
  host = null;
  if (closing) {
    for (const client of closing.guests.values()) client.end();
    await new Promise<void>((resolve) => {
      closing.server.close(() => resolve());
      // Streams above need a moment to flush; anything still open is cut.
      setTimeout(() => closing.server.closeAllConnections(), 200);
    });
  }
}
