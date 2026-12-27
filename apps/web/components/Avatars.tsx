"use client";

import { MicOffIcon } from "./CallControls";
import { useCall } from "@/lib/call";
import { initials } from "@/lib/identity";
import { usePeers, type Tab } from "@/lib/room";

const TAB_LABEL: Record<Tab, string> = { board: "Board", notes: "Notes", whiteboard: "Whiteboard" };

export function Avatars() {
  const peers = usePeers();
  const { speaking } = useCall();
  const shown = peers.slice(0, 5);
  const extra = peers.length - shown.length;

  return (
    <div className="flex items-center">
      <div className="flex -space-x-2">
        {shown.map((p) => (
          <div key={p.clientId} className="group relative">
            <span
              className={`grid size-8 place-items-center rounded-full text-xs font-semibold text-white ring-2 transition ${
                // A green halo while they're talking; the ring colour is also how
                // you tell who is in the call at a glance.
                speaking.has(p.clientId) ? "ring-emerald-500" : p.call ? "ring-emerald-200" : "ring-white"
              }`}
              style={{ background: p.user.color }}
            >
              {initials(p.user.name) || "?"}
            </span>
            {p.call?.muted && (
              <span className="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full bg-slate-700 text-white ring-2 ring-white">
                <MicOffIcon className="size-2.5" />
              </span>
            )}
            <span className="pointer-events-none absolute top-10 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 transition group-hover:opacity-100">
              {p.user.name}
              {p.isSelf ? " (you)" : ""}
              {p.tab ? ` · ${TAB_LABEL[p.tab]}` : ""}
              {p.call ? (p.call.muted ? " · muted" : " · in call") : ""}
            </span>
          </div>
        ))}
        {extra > 0 && (
          <span className="grid size-8 place-items-center rounded-full bg-slate-200 text-xs font-semibold text-slate-600 ring-2 ring-white">
            +{extra}
          </span>
        )}
      </div>
    </div>
  );
}
