import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";

import type { ShaderPresetId } from "@/shared/shader-presets";
import type { Episode } from "@/shared/types";
import type {
  PartyMemberStatus,
  PartyRequestAction,
  PartyShow,
} from "@/shared/watch-party/protocol";

import type { PlaybackTarget } from "./follower";
import { openLanGuest, openLanHost } from "./lan-transport";
import { openRelayGuest, openRelayHost } from "./relay-transport";
import { EMPTY_ROOM_VIEW, GuestRoom, type HostPlayback, HostRoom, type RoomView } from "./room";
import { generateRoomCode } from "./room-code";
import type { PartyTransportKind } from "./transport";

/** How the watch page lets a room read and drive its player. */
export interface PartyPlayer {
  read: () => HostPlayback | null;
  /** Host: carries out a request that was accepted. */
  perform: (action: PartyRequestAction, seconds: number) => void;
}

export interface PartySession extends RoomView {
  role: "host" | "guest" | null;
  kind: PartyTransportKind | null;
  /** Opening or joining a room. */
  busy: boolean;
  /** Why the last attempt failed or the room ended. */
  error: string | null;
  /** Internet host: the code to read out. */
  code: string | null;
  /** LAN host: what the guests type in. */
  lan: { pin: string; addresses: string[] } | null;
  /** Shader confirmed in this room; asked once and then reused for every episode. */
  shader: ShaderPresetId | null;
}

const NO_SESSION: PartySession = {
  ...EMPTY_ROOM_VIEW,
  role: null,
  kind: null,
  busy: false,
  error: null,
  code: null,
  lan: null,
  shader: null,
};

interface WatchPartyContextValue {
  session: PartySession;
  displayName: string;
  setDisplayName: (name: string) => void;
  createRoom: (kind: PartyTransportKind) => Promise<void>;
  joinWithCode: (code: string) => Promise<void>;
  joinLan: (address: string, pin: string) => Promise<void>;
  leave: () => Promise<void>;
  /** Host: announce the episode that is open. */
  publishShow: (show: PartyShow) => void;
  /** Guest: open the host's episode, for example after leaving it. */
  openShow: () => void;
  confirmShader: (preset: ShaderPresetId) => void;
  reportStatus: (status: PartyMemberStatus, showSeq: number) => void;
  /** Host: start without waiting for everybody. */
  startNow: () => void;
  answerRequest: (id: string, accepted: boolean) => void;
  /** Guest: ask the host for something. */
  sendRequest: (action: PartyRequestAction, seconds?: number) => void;
  attachPlayer: (player: PartyPlayer | null) => void;
  /** Host: the player played, paused, or moved. */
  playbackChanged: () => void;
  /** Guest: where the host is now. */
  getTarget: () => PlaybackTarget | null;
  /** Host: milliseconds until the common start. */
  getStartsInMs: () => number;
}

const WatchPartyContext = createContext<WatchPartyContextValue | null>(null);

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : "Could not connect";
}

/**
 * Owns the room. It lives above the routes, because a party has to survive going from
 * the party page to an episode and from one episode to the next.
 */
export function WatchPartyProvider({ children }: { children: React.ReactNode }) {
  const [displayName, setDisplayNameState] = useState("Ospite");
  const [session, setSession] = useState<PartySession>(NO_SESSION);
  const roomRef = useRef<HostRoom | GuestRoom | null>(null);
  const playerRef = useRef<PartyPlayer | null>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    void window.watchParty
      .getDisplayName()
      .then(setDisplayNameState)
      .catch(() => undefined);
  }, []);

  const setDisplayName = useCallback((name: string) => {
    void window.watchParty.setDisplayName(name).then((saved) => {
      setDisplayNameState(saved);
      roomRef.current?.setName(saved);
    });
  }, []);

  const isInRoom = session.role !== null;
  useEffect(() => {
    if (!isInRoom) return;
    void window.watchParty.keepAwake(true);
    return () => void window.watchParty.keepAwake(false);
  }, [isInRoom]);

  /** Ends whatever is running. `error` is shown on the party page. */
  const endRoom = useCallback(async (error: string | null) => {
    const room = roomRef.current;
    roomRef.current = null;
    setSession({ ...NO_SESSION, error });
    await room?.close();
  }, []);

  const leave = useCallback(() => endRoom(null), [endRoom]);

  /** Updates the screen, but only for the room that is still the current one. */
  const patchFor = useCallback((room: HostRoom | GuestRoom, patch: Partial<PartySession>) => {
    if (roomRef.current === room) setSession((current) => ({ ...current, ...patch }));
  }, []);

  const createRoom = useCallback(
    async (kind: PartyTransportKind) => {
      await endRoom(null);
      const selfId = crypto.randomUUID();
      const room: HostRoom = new HostRoom(
        selfId,
        displayName,
        () => playerRef.current?.read() ?? null,
        (view) => patchFor(room, view)
      );
      roomRef.current = room;
      setSession({ ...NO_SESSION, busy: true, kind });
      const events: Parameters<typeof openRelayHost>[2] = {
        onMessage: (message, from) => room.receive(message, from),
        onOnline: (online) => room.setOnline(online),
        onFailed: (reason) => {
          if (roomRef.current === room) void endRoom(reason);
        },
      };
      try {
        const details: Partial<PartySession> = {};
        if (kind === "lan") {
          const { transport, pin, addresses } = await openLanHost(events);
          room.attach(transport);
          details.lan = { pin, addresses };
        } else {
          const code = generateRoomCode();
          room.attach(await openRelayHost(code, selfId, events));
          details.code = code;
        }
        // Left while the room was opening: nobody owns this transport any more.
        if (roomRef.current !== room) await room.close();
        else patchFor(room, { ...details, role: "host", busy: false });
      } catch (error: unknown) {
        if (roomRef.current === room) await endRoom(describeError(error));
      }
    },
    [displayName, endRoom, patchFor]
  );

  const join = useCallback(
    async (
      kind: PartyTransportKind,
      open: (
        selfId: string,
        events: Parameters<typeof openRelayGuest>[2]
      ) => ReturnType<typeof openRelayGuest>
    ) => {
      await endRoom(null);
      const room: GuestRoom = new GuestRoom(
        displayName,
        (view) =>
          // Only the first word from the host proves that the room exists.
          patchFor(room, view.hostPresent ? { ...view, role: "guest", busy: false } : view),
        (reason) => {
          if (roomRef.current === room) void endRoom(reason);
        }
      );
      roomRef.current = room;
      setSession({ ...NO_SESSION, busy: true, kind });
      try {
        const transport = await open(crypto.randomUUID(), {
          onMessage: (message, from) => room.receive(message, from),
          onOnline: (online) => room.setOnline(online),
          onFailed: (reason) => {
            if (roomRef.current === room) void endRoom(reason);
          },
        });
        room.attach(transport);
        if (roomRef.current !== room) await room.close();
      } catch (error: unknown) {
        if (roomRef.current === room) await endRoom(describeError(error));
      }
    },
    [displayName, endRoom, patchFor]
  );

  const joinWithCode = useCallback(
    (code: string) => join("internet", (selfId, events) => openRelayGuest(code, selfId, events)),
    [join]
  );
  const joinLan = useCallback(
    (address: string, pin: string) =>
      join("lan", (selfId, events) => openLanGuest(address, pin, selfId, events)),
    [join]
  );

  const publishShow = useCallback((show: PartyShow) => {
    if (roomRef.current instanceof HostRoom) roomRef.current.setShow(show);
  }, []);

  const { role, show, showSeq } = session;
  const openShow = useCallback(() => {
    if (role !== "guest" || !show) return;
    const episode: Episode = {
      // The AniList id is the only one that means the same on every host.
      id: show.anilistMediaId != null ? String(show.anilistMediaId) : show.providerId,
      providerId: show.providerId,
      title: { english: show.title },
      thumbnail: null,
      index: show.episodeIndex,
      mode: show.mode,
      showName: show.title,
    };
    navigate("/watch", {
      // From one episode to the next, "back" should still leave the player.
      replace: pathname === "/watch",
      state: { episode, providerOverride: show.provider, partyShowSeq: showSeq },
    });
  }, [navigate, pathname, role, show, showSeq]);

  /**
   * Guest: follow the host to each new episode, from any page. Only once per episode,
   * so somebody who leaves the player is not dragged back into it.
   */
  const followedShowSeqRef = useRef(0);
  useEffect(() => {
    if (role === null) followedShowSeqRef.current = 0;
    if (role !== "guest" || !show || followedShowSeqRef.current === showSeq) return;
    followedShowSeqRef.current = showSeq;
    openShow();
  }, [role, show, showSeq, openShow]);

  const confirmShader = useCallback((shader: ShaderPresetId) => {
    setSession((current) => ({ ...current, shader }));
  }, []);

  const reportStatus = useCallback((status: PartyMemberStatus, forShowSeq: number) => {
    const room = roomRef.current;
    if (room instanceof HostRoom) room.setSelfStatus(status);
    else room?.setSelfStatus(status, forShowSeq);
  }, []);

  const startNow = useCallback(() => {
    if (roomRef.current instanceof HostRoom) roomRef.current.startNow();
  }, []);

  const answerRequest = useCallback((id: string, accepted: boolean) => {
    if (!(roomRef.current instanceof HostRoom)) return;
    const request = roomRef.current.answer(id, accepted);
    if (request && accepted) playerRef.current?.perform(request.action, request.seconds);
  }, []);

  const sendRequest = useCallback((action: PartyRequestAction, seconds = 0) => {
    if (roomRef.current instanceof GuestRoom) roomRef.current.request(action, seconds);
  }, []);

  const attachPlayer = useCallback((player: PartyPlayer | null) => {
    playerRef.current = player;
  }, []);

  const playbackChanged = useCallback(() => {
    if (roomRef.current instanceof HostRoom) roomRef.current.playbackChanged();
  }, []);

  const getTarget = useCallback(
    () => (roomRef.current instanceof GuestRoom ? roomRef.current.target() : null),
    []
  );
  const getStartsInMs = useCallback(
    () => (roomRef.current instanceof HostRoom ? roomRef.current.startsInMs() : 0),
    []
  );

  const value = useMemo<WatchPartyContextValue>(
    () => ({
      session,
      displayName,
      setDisplayName,
      createRoom,
      joinWithCode,
      joinLan,
      leave,
      publishShow,
      openShow,
      confirmShader,
      reportStatus,
      startNow,
      answerRequest,
      sendRequest,
      attachPlayer,
      playbackChanged,
      getTarget,
      getStartsInMs,
    }),
    [
      session,
      displayName,
      setDisplayName,
      createRoom,
      joinWithCode,
      joinLan,
      leave,
      publishShow,
      openShow,
      confirmShader,
      reportStatus,
      startNow,
      answerRequest,
      sendRequest,
      attachPlayer,
      playbackChanged,
      getTarget,
      getStartsInMs,
    ]
  );

  return <WatchPartyContext.Provider value={value}>{children}</WatchPartyContext.Provider>;
}

export function useWatchParty(): WatchPartyContextValue {
  const value = useContext(WatchPartyContext);
  if (!value) {
    throw new Error("useWatchParty must be used inside WatchPartyProvider");
  }
  return value;
}
