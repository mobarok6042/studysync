"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRoom, type Presence } from "./room";
import { CallSession, parseSignal, type CallSnapshot } from "./webrtc";

export type Call = CallSnapshot & {
  /** Client ids of everyone in the call, ours included, in join-agnostic order. */
  participants: number[];
  inCall: boolean;
  join: () => void;
  leave: () => void;
  toggleMute: () => void;
  dismissError: () => void;
};

const CallContext = createContext<Call | null>(null);

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error("useCall must be used inside <CallProvider>");
  return ctx;
}

const IDLE: CallSnapshot = { phase: "idle", muted: false, error: null, remotes: [], speaking: new Set() };

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { provider } = useRoom();
  const awareness = provider.awareness!;
  const me = awareness.clientID;

  // The listener set outlives any one session, so a session swapped in below
  // keeps feeding the same React subscribers.
  const listeners = useRef<Set<() => void>>(new Set());
  const newSession = useCallback(
    () =>
      new CallSession({
        clientId: me,
        send: (payload) => provider.sendStateless(payload),
        onChange: () => listeners.current.forEach((fn) => fn()),
      }),
    [me, provider],
  );
  const [session, setSession] = useState(newSession);

  const subscribe = useCallback((fn: () => void) => {
    const set = listeners.current;
    set.add(fn);
    return () => void set.delete(fn);
  }, []);
  const snapshot = useSyncExternalStore(
    subscribe,
    () => session.getSnapshot(),
    () => IDLE,
  );

  useEffect(() => {
    // React's development remount destroys the first session on cleanup, so
    // replace it rather than keeping a dead one around.
    if (session.isDestroyed) {
      setSession(() => newSession());
      return;
    }
    return () => session.destroy();
  }, [session, newSession]);

  // Relayed SDP/ICE from the room's other clients.
  useEffect(() => {
    const onStateless = ({ payload }: { payload: string }) => {
      const signal = parseSignal(payload, me);
      if (signal) void session.receive(signal);
    };
    provider.on("stateless", onStateless);
    return () => {
      provider.off("stateless", onStateless);
    };
  }, [provider, session, me]);

  // Who is in the call comes from awareness, the same channel as the avatars.
  // Tracked here rather than through `usePeers` so that a whiteboard pointer
  // moving does not re-render the whole room.
  const [participants, setParticipants] = useState<number[]>([]);
  useEffect(() => {
    const read = () => {
      const ids: number[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if ((state as Presence).call) ids.push(clientId);
      });
      ids.sort((a, b) => a - b);
      session.syncPeers(ids);
      setParticipants((prev) => (same(prev, ids) ? prev : ids));
    };
    read();
    awareness.on("change", read);
    return () => awareness.off("change", read);
  }, [awareness, session]);

  // Tell the room we're here (and whether we're muted); `null` means "not in the call".
  const live = snapshot.phase === "live";
  useEffect(() => {
    provider.setAwarenessField("call", live ? { muted: snapshot.muted } : null);
  }, [provider, live, snapshot.muted]);

  const call = useMemo<Call>(
    () => ({
      ...snapshot,
      participants,
      inCall: live,
      join: () => void session.join(),
      leave: () => session.leave(),
      toggleMute: () => session.setMuted(!session.getSnapshot().muted),
      dismissError: () => session.dismissError(),
    }),
    [snapshot, participants, live, session],
  );

  return (
    <CallContext.Provider value={call}>
      {children}
      <RemoteAudio call={call} />
    </CallContext.Provider>
  );
}

/**
 * One hidden <audio> per teammate. Rendered next to the room (not inside a tab)
 * so that switching between Board, Notes and Whiteboard never cuts the audio.
 */
function RemoteAudio({ call }: { call: Call }) {
  return (
    <>
      {call.remotes.map((peer) => (
        <audio
          key={peer.clientId}
          autoPlay
          // Keeping the stream attached to a sink element also matters for the
          // speaking meter: Chrome gives Web Audio silence otherwise.
          ref={(el) => {
            if (el && el.srcObject !== peer.stream) {
              el.srcObject = peer.stream;
              el.play().catch(() => {});
            }
          }}
        />
      ))}
    </>
  );
}

function same(a: number[], b: number[]) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
