import type { PartyGuestMessage, PartyHostMessage } from "@/shared/watch-party/protocol";

import type { GuestTransport, HostTransport, PartyTransportEvents } from "./transport";

/**
 * Transport for rooms on the local network, backed by the main process.
 *
 * The renderer cannot open these connections itself: it is served from `file://`,
 * and a request from there to `http://192.168.x.x` is refused as cross-origin. Main
 * validates every message before passing it on, hence the plain casts.
 */
async function close(): Promise<void> {
  window.watchParty.setListener(null);
  await window.watchParty.stop();
}

export async function openLanHost(
  events: PartyTransportEvents<PartyGuestMessage>
): Promise<{ transport: HostTransport; pin: string; addresses: string[] }> {
  window.watchParty.setListener({
    onMessage: (message, from) => events.onMessage(message as PartyGuestMessage, from),
    onOnline: events.onOnline,
    onFailed: events.onFailed,
  });
  const { pin, addresses } = await window.watchParty.startHost();
  return {
    pin,
    addresses,
    transport: {
      kind: "lan",
      send: (message, to) => void window.watchParty.send(message, to),
      close,
    },
  };
}

export async function openLanGuest(
  address: string,
  pin: string,
  selfId: string,
  events: PartyTransportEvents<PartyHostMessage>
): Promise<GuestTransport> {
  window.watchParty.setListener({
    onMessage: (message, from) => events.onMessage(message as PartyHostMessage, from),
    onOnline: events.onOnline,
    onFailed: events.onFailed,
  });
  const result = await window.watchParty.join(address, pin, selfId);
  if (result.ok === false) {
    window.watchParty.setListener(null);
    throw new Error(result.error);
  }
  return { kind: "lan", send: (message) => void window.watchParty.send(message), close };
}
