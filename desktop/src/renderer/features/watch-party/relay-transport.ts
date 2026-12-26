import { PARTY_MAX_MESSAGE_CHARS, parsePartyMessage } from "@/shared/watch-party/protocol";
import type {
  PartyGuestMessage,
  PartyHostMessage,
  PartyMessage,
} from "@/shared/watch-party/protocol";

import { MqttLink } from "./mqtt-link";
import { deriveRoomSecrets } from "./room-code";
import type { GuestTransport, HostTransport, PartyTransportEvents } from "./transport";

/**
 * Transport for rooms over the internet.
 *
 * Messages pass through free public MQTT servers, encrypted with the room code. An
 * earlier version connected the two computers directly (WebRTC), which needed two
 * very long codes exchanged by hand and failed whenever a router or a firewall
 * refused the direct path. Here both sides only make outgoing connections, which
 * every home network allows, and a party is a few small messages per second.
 *
 * Every message goes through all the servers at once and duplicates are dropped, so
 * the room survives as long as one of them works.
 */
const RELAY_URLS = [
  "wss://broker.emqx.io:8084/mqtt",
  "wss://broker.hivemq.com:8884/mqtt",
  "wss://mqtt.eclipseprojects.io/mqtt",
];

/** Copies of a message arrive within seconds, so a short memory is enough. */
const REMEMBERED_MESSAGES = 512;

interface Envelope {
  id: string;
  from: string;
  to?: string;
  msg: unknown;
}

function parseEnvelope(text: string): Envelope | null {
  try {
    const raw = JSON.parse(text) as Partial<Envelope> | null;
    if (typeof raw?.id !== "string" || typeof raw.from !== "string") return null;
    return {
      id: raw.id,
      from: raw.from.slice(0, 64),
      msg: raw.msg,
      ...(typeof raw.to === "string" ? { to: raw.to } : {}),
    };
  } catch {
    return null;
  }
}

async function openRelay<Inbound extends PartyMessage>(
  code: string,
  selfId: string,
  events: PartyTransportEvents<Inbound>,
  side: { listenTo: "host" | "guest"; parse: (raw: unknown) => Inbound | null }
): Promise<{ send: (message: PartyMessage, to?: string) => void; close: () => Promise<void> }> {
  const secrets = await deriveRoomSecrets(code);
  const [readTopic, writeTopic] =
    side.listenTo === "host"
      ? [secrets.hostTopic, secrets.guestTopic]
      : [secrets.guestTopic, secrets.hostTopic];

  const seen = new Set<string>();
  let closed = false;
  let online = false;

  const receive = async (payload: Uint8Array) => {
    // Four bytes per character at worst, plus the envelope.
    if (payload.length > PARTY_MAX_MESSAGE_CHARS * 4 + 1024) return;
    const text = await secrets.decrypt(payload);
    if (closed || text === null) return;
    const envelope = parseEnvelope(text);
    if (!envelope || seen.has(envelope.id)) return;
    seen.add(envelope.id);
    if (seen.size > REMEMBERED_MESSAGES) {
      const [oldest] = seen;
      seen.delete(oldest);
    }
    if (envelope.to && envelope.to !== selfId) return;
    const message = side.parse(envelope.msg);
    if (message) events.onMessage(message, envelope.from);
  };

  const links: MqttLink[] = [];
  const reportOnline = () => {
    const next = links.some((link) => link.isReady);
    if (closed || next === online) return;
    online = next;
    events.onOnline(next);
  };
  for (const url of RELAY_URLS) {
    links.push(new MqttLink(url, readTopic, (payload) => void receive(payload), reportOnline));
  }

  /** Encryption is asynchronous; the queue keeps messages in the order they were sent. */
  let queue = Promise.resolve();
  const publish = async (message: PartyMessage, to?: string) => {
    const envelope: Envelope = { id: crypto.randomUUID(), from: selfId, msg: message };
    if (to) envelope.to = to;
    const sealed = await secrets.encrypt(JSON.stringify(envelope));
    for (const link of links) link.publish(writeTopic, sealed);
  };

  return {
    send(message, to) {
      if (closed) return;
      queue = queue.then(() => publish(message, to)).catch((): void => undefined);
    },
    async close() {
      closed = true;
      // The last message says goodbye, so it has to leave first.
      await queue;
      for (const link of links) link.close();
    },
  };
}

export async function openRelayHost(
  code: string,
  selfId: string,
  events: PartyTransportEvents<PartyGuestMessage>
): Promise<HostTransport> {
  const relay = await openRelay(code, selfId, events, {
    listenTo: "guest",
    parse: (raw) => parsePartyMessage(raw, "guest"),
  });
  return { kind: "internet", ...relay };
}

export async function openRelayGuest(
  code: string,
  selfId: string,
  events: PartyTransportEvents<PartyHostMessage>
): Promise<GuestTransport> {
  const relay = await openRelay(code, selfId, events, {
    listenTo: "host",
    parse: (raw) => parsePartyMessage(raw, "host"),
  });
  return { kind: "internet", send: (message) => relay.send(message), close: relay.close };
}
