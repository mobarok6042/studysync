"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { loadIdentity, saveIdentity } from "@/lib/identity";
import { newRoomId, ROOM_ID } from "@/lib/ids";

const FEATURES = [
  { title: "Task board", body: "To do, doing, done. Drag cards and everyone sees it instantly." },
  { title: "Shared notes", body: "A rich-text doc with live carets showing who is typing where." },
  { title: "Whiteboard", body: "Draw, add shapes and sticky notes, and follow live cursors." },
];

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setName(loadIdentity()?.name ?? "");
  }, []);

  function go(roomId: string) {
    if (!name.trim()) {
      setError("Enter your name first so others know who you are.");
      return;
    }
    saveIdentity(name);
    router.push(`/room/${roomId}`);
  }

  function join(e: React.FormEvent) {
    e.preventDefault();
    // Accept a bare code or a full pasted room link.
    const id = code.trim().split("/").filter(Boolean).pop() ?? "";
    if (!ROOM_ID.test(id)) {
      setError("That room code doesn't look right.");
      return;
    }
    go(id);
  }

  return (
    <main className="mx-auto flex min-h-full max-w-5xl flex-col px-6 py-8">
      <Logo className="text-lg" />

      <section className="grid flex-1 items-center gap-12 py-12 md:grid-cols-[1.1fr_1fr]">
        <div>
          <p className="mb-3 inline-block rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">
            Real-time · conflict-free · no sign-up
          </p>
          <h1 className="text-4xl font-bold leading-tight tracking-tight md:text-5xl">
            Plan, write and sketch <span className="text-brand-600">together</span>.
          </h1>
          <p className="mt-4 max-w-md text-slate-600">
            StudySync gives your study group one room with a task board, shared notes and a
            whiteboard. Every change syncs live, and it keeps working offline.
          </p>
          <ul className="mt-8 grid gap-3 sm:grid-cols-3">
            {FEATURES.map((f) => (
              <li key={f.title} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm font-semibold">{f.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{f.body}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-200/60">
          <label className="text-sm font-medium" htmlFor="name">Your name</label>
          <input
            id="name"
            value={name}
            onChange={(e) => { setName(e.target.value); setError(""); }}
            placeholder="e.g. Alex"
            maxLength={24}
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
          />

          <button
            onClick={() => go(newRoomId())}
            className="mt-4 w-full rounded-lg bg-brand-600 px-4 py-2.5 font-medium text-white shadow-sm transition hover:bg-brand-700 active:scale-[0.99]"
          >
            Create a new room
          </button>

          <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200" /> or join one <span className="h-px flex-1 bg-slate-200" />
          </div>

          <form onSubmit={join} className="flex gap-2">
            <input
              value={code}
              onChange={(e) => { setCode(e.target.value); setError(""); }}
              placeholder="Room code or link"
              aria-label="Room code or link"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2.5 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
            />
            <button className="rounded-lg border border-slate-300 px-4 py-2.5 font-medium transition hover:bg-slate-50">
              Join
            </button>
          </form>

          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        </div>
      </section>

      <footer className="text-xs text-slate-400">Built with Next.js, Yjs and Hocuspocus.</footer>
    </main>
  );
}
