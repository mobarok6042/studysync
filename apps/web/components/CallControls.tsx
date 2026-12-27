"use client";

import { useCall } from "@/lib/call";
import { initials } from "@/lib/identity";
import { usePeers } from "@/lib/room";

/**
 * Header controls for the room's audio call: join, mute, leave, and who is in it.
 * Everything peer-related comes from awareness, so it stays in step with the avatars.
 */
export function CallControls() {
  const call = useCall();
  const peers = usePeers();
  const inCall = peers.filter((p) => p.call);
  const others = inCall.filter((p) => !p.isSelf).length;
  const connecting = call.remotes.some((r) => r.phase === "connecting");

  if (!call.inCall) {
    return (
      <div className="relative">
        <button
          onClick={call.join}
          disabled={call.phase === "joining"}
          className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 disabled:opacity-60"
          title={others ? `${others} ${others === 1 ? "person is" : "people are"} on a call` : "Start an audio call for this room"}
        >
          <MicIcon className="size-4" />
          <span className="hidden sm:inline">{call.phase === "joining" ? "Joining…" : "Audio"}</span>
          {others > 0 && (
            <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 text-xs font-semibold text-emerald-700">
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
              {others}
            </span>
          )}
        </button>
        {call.error && <CallError message={call.error} onDismiss={call.dismissError} />}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 rounded-lg bg-emerald-50 p-1 ring-1 ring-emerald-200 ring-inset">
      <div className="flex -space-x-1.5 pl-1" aria-label="In the call">
        {inCall.slice(0, 4).map((p) => (
          <span
            key={p.clientId}
            title={`${p.user.name}${p.isSelf ? " (you)" : ""}${p.call?.muted ? " · muted" : ""}`}
            className={`grid size-6 place-items-center rounded-full text-[10px] font-semibold text-white ring-2 transition ${
              call.speaking.has(p.clientId) ? "ring-emerald-500" : "ring-emerald-50"
            } ${p.call?.muted ? "opacity-50" : ""}`}
            style={{ background: p.user.color }}
          >
            {initials(p.user.name) || "?"}
          </span>
        ))}
        {inCall.length > 4 && (
          <span className="grid size-6 place-items-center rounded-full bg-emerald-600 text-[10px] font-semibold text-white ring-2 ring-emerald-50">
            +{inCall.length - 4}
          </span>
        )}
      </div>

      <span className="px-1 text-xs font-medium text-emerald-800" aria-live="polite">
        {others === 0 ? "Waiting…" : connecting ? "Connecting…" : "Live"}
      </span>

      <button
        onClick={call.toggleMute}
        aria-pressed={call.muted}
        title={call.muted ? "Unmute (your mic is off)" : "Mute"}
        className={`grid size-8 place-items-center rounded-md transition ${
          call.muted ? "bg-amber-500 text-white hover:bg-amber-600" : "text-emerald-800 hover:bg-emerald-100"
        }`}
      >
        {call.muted ? <MicOffIcon className="size-4" /> : <MicIcon className="size-4" />}
        <span className="sr-only">{call.muted ? "Unmute" : "Mute"}</span>
      </button>

      <button
        onClick={call.leave}
        title="Leave the call"
        className="grid size-8 place-items-center rounded-md bg-rose-600 text-white transition hover:bg-rose-700"
      >
        <HangUpIcon className="size-4" />
        <span className="sr-only">Leave call</span>
      </button>
    </div>
  );
}

function CallError({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div
      role="alert"
      className="absolute top-11 right-0 z-50 w-64 rounded-lg bg-slate-900 p-3 text-left text-xs text-white shadow-lg"
    >
      {message}
      <button onClick={onDismiss} className="mt-2 block font-semibold text-slate-300 hover:text-white">
        Dismiss
      </button>
    </div>
  );
}

type IconProps = { className?: string };
const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export function MicIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden {...stroke}>
      <rect x="9" y="2.5" width="6" height="12" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </svg>
  );
}

export function MicOffIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden {...stroke}>
      <path d="M9 5.5A3 3 0 0 1 15 5.5v5.2M15 14.2a3 3 0 0 1-6-2.2V9" />
      <path d="M5.5 11a6.5 6.5 0 0 0 10.2 5.3M18.5 11v.6M12 17.5V21" />
      <path d="M3.5 3.5l17 17" />
    </svg>
  );
}

function HangUpIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden {...stroke}>
      <path d="M2.8 12.8c4.8-4.6 13.6-4.6 18.4 0 1 1 .6 2.3-.4 2.8l-2.6 1.2c-.8.4-1.7.1-2.1-.7l-.8-1.6c-.2-.4-.6-.7-1.1-.8a12 12 0 0 0-4.4 0c-.5.1-.9.4-1.1.8l-.8 1.6c-.4.8-1.3 1.1-2.1.7l-2.6-1.2c-1-.5-1.4-1.8-.4-2.8Z" />
    </svg>
  );
}
