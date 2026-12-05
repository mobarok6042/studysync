export const USER_COLORS = [
  "#6366f1", "#ec4899", "#f59e0b", "#10b981",
  "#0ea5e9", "#8b5cf6", "#ef4444", "#14b8a6",
];

export type Identity = { name: string; color: string };

const KEY = "studysync:identity";

export function loadIdentity(): Identity | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Identity) : null;
  } catch {
    return null;
  }
}

export function saveIdentity(name: string): Identity {
  const existing = loadIdentity();
  const color =
    existing?.color ?? USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
  const identity = { name: name.trim().slice(0, 24), color };
  localStorage.setItem(KEY, JSON.stringify(identity));
  return identity;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.match(/[\p{L}\d]/u)?.[0]?.toUpperCase() ?? "")
    .join("");
}
