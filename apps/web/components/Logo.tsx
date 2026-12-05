export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <span className="grid size-7 place-items-center rounded-lg bg-brand-600 text-white shadow-sm">
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M7 8c0-2 2-3 5-3s5 1 5 3" />
          <path d="M17 16c0 2-2 3-5 3s-5-1-5-3" />
          <path d="M7 8c0 4 10 4 10 8" />
        </svg>
      </span>
      StudySync
    </span>
  );
}
