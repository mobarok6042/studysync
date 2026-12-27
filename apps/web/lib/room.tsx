"use client";

import { HocuspocusProvider } from "@hocuspocus/provider";
import { createContext, useContext, useEffect, useState } from "react";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import type { Identity } from "./identity";

export type Tab = "board" | "notes" | "whiteboard";

/** What each client shares with the others through Yjs awareness. */
export type Presence = {
  user: Identity;
  tab?: Tab;
  /** Whiteboard pointer in world coordinates. (Not "cursor": the notes editor uses that field.) */
  pointer?: { x: number; y: number } | null;
  /** In-progress pen stroke, so others see it while it is being drawn. */
  draft?: { points: number[]; color: string } | null;
  /** Set while this client is in the room's audio call. */
  call?: { muted: boolean } | null;
};

export type Peer = Presence & { clientId: number; isSelf: boolean };

export type RoomConnection = {
  doc: Y.Doc;
  provider: HocuspocusProvider;
};

const SYNC_URL = process.env.NEXT_PUBLIC_SYNC_URL ?? "ws://localhost:1234";

export function useRoomConnection(roomId: string, identity: Identity | null) {
  const [conn, setConn] = useState<RoomConnection | null>(null);

  useEffect(() => {
    if (!identity) return;
    const doc = new Y.Doc();
    // A local copy in IndexedDB: the room opens instantly and edits made offline
    // are kept, then merged with everyone else's (CRDT) when the socket reconnects.
    const local = new IndexeddbPersistence(`studysync:${roomId}`, doc);
    const provider = new HocuspocusProvider({ url: SYNC_URL, name: roomId, document: doc });
    provider.setAwarenessField("user", identity);
    setConn({ doc, provider });
    return () => {
      provider.destroy();
      local.destroy();
      doc.destroy();
      setConn(null);
    };
    // Identity changes are pushed through awareness below, not by reconnecting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, identity !== null]);

  useEffect(() => {
    if (conn && identity) conn.provider.setAwarenessField("user", identity);
  }, [conn, identity]);

  return conn;
}

const RoomContext = createContext<RoomConnection | null>(null);
export const RoomProvider = RoomContext.Provider;

export function useRoom() {
  const ctx = useContext(RoomContext);
  if (!ctx) throw new Error("useRoom must be used inside <RoomProvider>");
  return ctx;
}

export type Status = "connecting" | "connected" | "disconnected";

export function useStatus(provider: HocuspocusProvider): { status: Status; synced: boolean } {
  const [status, setStatus] = useState<Status>("connecting");
  const [synced, setSynced] = useState(provider.isSynced);
  useEffect(() => {
    const onStatus = ({ status }: { status: string }) => setStatus(status as Status);
    const onSynced = ({ state }: { state: boolean }) => setSynced(state);
    provider.on("status", onStatus);
    provider.on("synced", onSynced);
    return () => {
      provider.off("status", onStatus);
      provider.off("synced", onSynced);
    };
  }, [provider]);
  return { status, synced };
}

/** Live list of everyone in the room (including you), from awareness. */
export function usePeers(): Peer[] {
  const { provider } = useRoom();
  const awareness = provider.awareness!;
  const [peers, setPeers] = useState<Peer[]>([]);
  useEffect(() => {
    const read = () => {
      const list: Peer[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if (state.user) {
          list.push({ ...(state as Presence), clientId, isSelf: clientId === awareness.clientID });
        }
      });
      list.sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.clientId - b.clientId);
      setPeers(list);
    };
    read();
    awareness.on("change", read);
    return () => awareness.off("change", read);
  }, [awareness]);
  return peers;
}

/**
 * Subscribe a component to a Yjs type and get a plain-JSON snapshot of it.
 * Re-renders whenever the type (or anything nested in it) changes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useYSnapshot<T>(type: Y.AbstractType<any>): T {
  const [snapshot, setSnapshot] = useState<T>(() => type.toJSON() as T);
  useEffect(() => {
    const update = () => setSnapshot(type.toJSON() as T);
    update();
    type.observeDeep(update);
    return () => type.unobserveDeep(update);
  }, [type]);
  return snapshot;
}
