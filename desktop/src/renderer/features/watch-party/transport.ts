import type {
  PartyGuestMessage,
  PartyHostMessage,
  PartyMessage,
} from "@/shared/watch-party/protocol";

/**
 * How bytes travel. The session talks only to this interface, so a room on the
 * local network and one over the internet behave exactly the same.
 */
export type PartyTransportKind = "lan" | "internet";

export type PartyTransportEvents<Inbound extends PartyMessage> = {
  /** `from` identifies the sender for as long as it stays in the room. */
  onMessage: (message: Inbound, from: string) => void;
  /** Whether messages can currently leave this computer. Reconnection is automatic. */
  onOnline: (online: boolean) => void;
  /** The room is gone for good; the transport has stopped trying. */
  onFailed: (reason: string) => void;
};

export interface HostTransport {
  readonly kind: PartyTransportKind;
  /** Without `to`, the message goes to every guest. */
  send(message: PartyHostMessage, to?: string): void;
  close(): Promise<void>;
}

export interface GuestTransport {
  readonly kind: PartyTransportKind;
  send(message: PartyGuestMessage): void;
  close(): Promise<void>;
}
