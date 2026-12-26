/**
 * One connection to an MQTT 3.1.1 server over WebSocket.
 *
 * Only what a party needs: subscribe to one topic, publish without delivery
 * guarantees, reconnect for ever. A lost message is replaced by the next one (see
 * the protocol), so MQTT's acknowledged delivery would add nothing.
 */

const PACKET = { connect: 1, connack: 2, publish: 3, subscribe: 8, suback: 9, ping: 12, pong: 13 };

const KEEP_ALIVE_S = 30;
const PING_INTERVAL_MS = 15_000;
/** Covers both a server that never answers and a connection that silently died. */
const SILENCE_LIMIT_MS = 35_000;
const HANDSHAKE_LIMIT_MS = 10_000;
const MAX_RETRY_MS = 15_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function lengthPrefixed(text: string): number[] {
  const bytes = encoder.encode(text);
  return [bytes.length >> 8, bytes.length & 0xff, ...bytes];
}

function packet(type: number, flags: number, header: number[], payload?: Uint8Array): Uint8Array {
  const size = header.length + (payload?.length ?? 0);
  // Variable-length size: seven bits per byte, high bit means "more follows".
  const sizeBytes: number[] = [];
  let rest = size;
  do {
    const byte = rest % 128;
    rest = Math.floor(rest / 128);
    sizeBytes.push(rest > 0 ? byte | 0x80 : byte);
  } while (rest > 0);

  const out = new Uint8Array(1 + sizeBytes.length + size);
  out[0] = (type << 4) | flags;
  out.set(sizeBytes, 1);
  out.set(header, 1 + sizeBytes.length);
  if (payload) out.set(payload, 1 + sizeBytes.length + header.length);
  return out;
}

/** Splits a byte stream into packets: a WebSocket message may hold part of one, or several. */
export class PacketReader {
  private pending = new Uint8Array(0);

  read(chunk: Uint8Array): Array<{ type: number; flags: number; body: Uint8Array }> {
    const data = new Uint8Array(this.pending.length + chunk.length);
    data.set(this.pending);
    data.set(chunk, this.pending.length);

    const packets: Array<{ type: number; flags: number; body: Uint8Array }> = [];
    let start = 0;
    while (start < data.length) {
      let size = 0;
      let scale = 1;
      let cursor = start + 1;
      let sizeIsComplete = false;
      while (cursor < data.length) {
        const byte = data[cursor++];
        size += (byte & 0x7f) * scale;
        scale *= 128;
        if ((byte & 0x80) === 0) {
          sizeIsComplete = true;
          break;
        }
      }
      if (!sizeIsComplete || cursor + size > data.length) break;
      packets.push({
        type: data[start] >> 4,
        flags: data[start] & 0x0f,
        body: data.slice(cursor, cursor + size),
      });
      start = cursor + size;
    }
    this.pending = data.slice(start);
    return packets;
  }
}

export class MqttLink {
  private socket: WebSocket | null = null;
  private ready = false;
  private closed = false;
  private attempts = 0;
  private lastHeardAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private handshakeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly url: string,
    private readonly topic: string,
    private readonly onMessage: (payload: Uint8Array) => void,
    private readonly onReadyChange: () => void
  ) {
    this.open();
  }

  get isReady(): boolean {
    return this.ready;
  }

  publish(topic: string, payload: Uint8Array): void {
    if (this.ready) this.write(packet(PACKET.publish, 0, lengthPrefixed(topic), payload));
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retryTimer);
    this.drop();
  }

  private write(bytes: Uint8Array): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(bytes);
  }

  private open(): void {
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url, "mqtt");
    } catch {
      this.retry();
      return;
    }
    this.socket = socket;
    socket.binaryType = "arraybuffer";
    const reader = new PacketReader();

    this.handshakeTimer = setTimeout(() => this.retry(), HANDSHAKE_LIMIT_MS);

    socket.onopen = () => {
      const clientId = `ap${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
      const cleanSession = 0x02;
      this.write(
        packet(PACKET.connect, 0, [
          ...lengthPrefixed("MQTT"),
          4, // protocol level of MQTT 3.1.1
          cleanSession,
          0,
          KEEP_ALIVE_S,
          ...lengthPrefixed(clientId),
        ])
      );
    };
    socket.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      this.lastHeardAt = Date.now();
      for (const { type, flags, body } of reader.read(new Uint8Array(event.data))) {
        this.handle(type, flags, body);
      }
    };
    socket.onerror = () => this.retry();
    socket.onclose = () => this.retry();
  }

  private handle(type: number, flags: number, body: Uint8Array): void {
    if (type === PACKET.connack) {
      if (body[1] !== 0) {
        this.retry();
        return;
      }
      const packetId = [0, 1];
      const bestEffort = 0;
      this.write(
        packet(PACKET.subscribe, 0x02, [...packetId, ...lengthPrefixed(this.topic), bestEffort])
      );
    } else if (type === PACKET.suback) {
      const refused = 0x80;
      if (body[2] === refused) {
        this.retry();
        return;
      }
      clearTimeout(this.handshakeTimer);
      this.attempts = 0;
      this.pingTimer = setInterval(() => {
        if (Date.now() - this.lastHeardAt > SILENCE_LIMIT_MS) this.retry();
        else this.write(packet(PACKET.ping, 0, []));
      }, PING_INTERVAL_MS);
      this.setReady(true);
    } else if (type === PACKET.publish) {
      const topicLength = (body[0] << 8) | body[1];
      const qos = (flags >> 1) & 0x03;
      const topic = decoder.decode(body.subarray(2, 2 + topicLength));
      if (topic === this.topic) this.onMessage(body.slice(2 + topicLength + (qos > 0 ? 2 : 0)));
    }
  }

  private setReady(ready: boolean): void {
    if (this.ready === ready) return;
    this.ready = ready;
    this.onReadyChange();
  }

  /** Abandons the current socket without letting its late events reach us. */
  private drop(): void {
    clearTimeout(this.handshakeTimer);
    clearInterval(this.pingTimer);
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      socket.close();
    }
    if (!this.closed) this.setReady(false);
    this.ready = false;
  }

  private retry(): void {
    this.drop();
    if (this.closed) return;
    clearTimeout(this.retryTimer);
    const delay = Math.min(1000 * 2 ** this.attempts, MAX_RETRY_MS);
    this.attempts += 1;
    this.retryTimer = setTimeout(() => this.open(), delay);
  }
}
