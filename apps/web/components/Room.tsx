"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatars } from "./Avatars";
import { Board } from "./Board";
import { CallControls } from "./CallControls";
import { Logo } from "./Logo";
import { Notes } from "./Notes";
import { Whiteboard } from "./Whiteboard";
import { CallProvider } from "@/lib/call";
import { loadIdentity, saveIdentity, type Identity } from "@/lib/identity";
import { ROOM_ID } from "@/lib/ids";
import { RoomProvider, useRoom, useRoomConnection, useStatus, type Tab } from "@/lib/room";

const TABS: { id: Tab; label: string }[] = [
  { id: "board", label: "Board" },
  { id: "notes", label: "Notes" },
  { id: "whiteboard", label: "Whiteboard" },
];

export function Room({ roomId }: { roomId: string }) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setIdentity(loadIdentity());
    setChecked(true);
  }, []);

  const valid = ROOM_ID.test(roomId);
  const conn = useRoomConnection(valid ? roomId : "invalid", valid ? identity : null);

  if (!valid) {
    return (
      <Centered>
        <p className="font-medium">That room link isn&apos;t valid.</p>
        <Link href="/" className="mt-3 inline-block text-brand-600 hover:underline">Go home</Link>
      </Centered>
    );
  }
  if (!checked) return null;
  if (!identity) return <NamePrompt onDone={(name) => setIdentity(saveIdentity(name))} />;
  if (!conn) return <Centered><Spinner /> Connecting…</Centered>;

  return (
    <RoomProvider value={conn}>
      <CallProvider>
        <RoomView roomId={roomId} />
      </CallProvider>
    </RoomProvider>
  );
}

function RoomView({ roomId }: { roomId: string }) {
  const { provider } = useRoom();
  const { status, synced } = useStatus(provider);
  const [tab, setTab] = useState<Tab>("board");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    provider.setAwarenessField("tab", tab);
  }, [provider, tab]);

  async function copyLink() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-4 py-2.5">
        <Link href="/" aria-label="StudySync home"><Logo /></Link>

        <nav className="order-last flex w-full gap-1 rounded-lg bg-slate-100 p-1 sm:order-none sm:w-auto" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition sm:flex-none ${
                tab === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <StatusDot status={status} synced={synced} />
          <Avatars />
          <CallControls />
          <button
            onClick={copyLink}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700"
            title={`Room code: ${roomId}`}
          >
            {copied ? "Link copied!" : "Invite"}
          </button>
        </div>
      </header>

      <main className="relative min-h-0 flex-1">
        {!synced && status !== "disconnected" ? (
          <Centered><Spinner /> Loading room…</Centered>
        ) : tab === "board" ? (
          <Board />
        ) : tab === "notes" ? (
          <Notes />
        ) : (
          <Whiteboard />
        )}
      </main>
    </div>
  );
}

function StatusDot({ status, synced }: { status: string; synced: boolean }) {
  const online = status === "connected";
  const label = !online ? (status === "connecting" ? "Connecting" : "Offline: changes saved locally") : synced ? "Live" : "Syncing";
  return (
    <span className="hidden items-center gap-1.5 text-xs text-slate-500 md:flex" aria-live="polite">
      <span className={`size-2 rounded-full ${online ? (synced ? "bg-emerald-500" : "bg-amber-400") : "bg-slate-400"}`} />
      {label}
    </span>
  );
}

function NamePrompt({ onDone }: { onDone: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <Centered>
      <form
        onSubmit={(e) => { e.preventDefault(); if (name.trim()) onDone(name); }}
        className="w-80 rounded-2xl border border-slate-200 bg-white p-6 text-left shadow-xl shadow-slate-200/60"
      >
        <Logo />
        <p className="mt-4 font-medium">You&apos;ve been invited to a study room</p>
        <p className="text-sm text-slate-500">What should others call you?</p>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={24}
          placeholder="Your name"
          className="mt-4 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
        />
        <button className="mt-3 w-full rounded-lg bg-brand-600 py-2.5 font-medium text-white hover:bg-brand-700">
          Join room
        </button>
      </form>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="grid h-full place-items-center p-6 text-center text-slate-600"><div className="flex flex-col items-center gap-2">{children}</div></div>;
}

function Spinner() {
  return <span className="size-5 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />;
}
