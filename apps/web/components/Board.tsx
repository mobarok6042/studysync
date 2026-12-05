"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import { newId } from "@/lib/ids";
import { usePeers, useRoom, useYSnapshot } from "@/lib/room";

type Column = "todo" | "doing" | "done";
type Task = {
  id: string;
  title: string;
  column: Column;
  /** Fractional index: inserting between a and b uses (a + b) / 2, so no renumbering. */
  order: number;
  createdBy: string;
  color: string;
  due?: string;
};

const COLUMNS: { id: Column; label: string; accent: string }[] = [
  { id: "todo", label: "To do", accent: "bg-slate-400" },
  { id: "doing", label: "In progress", accent: "bg-amber-400" },
  { id: "done", label: "Done", accent: "bg-emerald-500" },
];

export function Board() {
  const { doc } = useRoom();
  // Each task is its own Y.Map, so two people editing different fields
  // of the same card (e.g. title vs. column) never overwrite each other.
  const tasksMap = useMemo(() => doc.getMap<Y.Map<unknown>>("tasks"), [doc]);
  const tasks = useYSnapshot<Record<string, Task>>(tasksMap);
  const me = usePeers().find((p) => p.isSelf)?.user;
  const undo = useMemo(() => new Y.UndoManager(tasksMap), [tasksMap]);
  useEffect(() => () => undo.destroy(), [undo]);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ column: Column; index: number } | null>(null);

  const byColumn = useMemo(() => {
    const out: Record<Column, Task[]> = { todo: [], doing: [], done: [] };
    for (const [id, t] of Object.entries(tasks)) {
      if (t && out[t.column]) out[t.column].push({ ...t, id });
    }
    for (const list of Object.values(out)) list.sort((a, b) => a.order - b.order);
    return out;
  }, [tasks]);

  const total = Object.keys(tasks).length;
  const done = byColumn.done.length;

  // Ctrl/Cmd+Z only undoes *your* changes, never a teammate's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) undo.redo(); else undo.undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo]);

  function addTask(column: Column, title: string) {
    const list = byColumn[column];
    const task = new Y.Map<unknown>();
    doc.transact(() => {
      task.set("title", title);
      task.set("column", column);
      task.set("order", (list.at(-1)?.order ?? 0) + 1);
      task.set("createdBy", me?.name ?? "Someone");
      task.set("color", me?.color ?? "#64748b");
      tasksMap.set(newId(), task);
    });
  }

  function update(id: string, fields: Partial<Task>) {
    const task = tasksMap.get(id);
    if (!task) return;
    doc.transact(() => {
      for (const [k, v] of Object.entries(fields)) {
        if (v === undefined) task.delete(k); else task.set(k, v);
      }
    });
  }

  function remove(id: string) {
    tasksMap.delete(id);
  }

  function drop(column: Column, index: number) {
    if (!dragId) return;
    const list = byColumn[column].filter((t) => t.id !== dragId);
    const before = list[index - 1]?.order;
    const after = list[index]?.order;
    const order =
      before === undefined && after === undefined ? 1
      : before === undefined ? after! - 1
      : after === undefined ? before + 1
      : (before + after) / 2;
    update(dragId, { column, order });
    setDragId(null);
    setDropTarget(null);
  }

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">Study plan</h2>
            <p className="text-sm text-slate-500">Drag cards between columns. Double-click a card to rename it.</p>
          </div>
          {total > 0 && (
            <div className="w-40 text-right">
              <p className="text-xs text-slate-500">{done} of {total} done</p>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(done / total) * 100}%` }} />
              </div>
            </div>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {COLUMNS.map((col) => {
            const list = byColumn[col.id];
            return (
              <section
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  // Dropping on empty column space appends to the end.
                  if (e.target === e.currentTarget) setDropTarget({ column: col.id, index: list.length });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(col.id, dropTarget?.column === col.id ? dropTarget.index : list.length);
                }}
                className={`flex min-h-64 flex-col rounded-xl border bg-slate-100/70 p-3 transition ${
                  dropTarget?.column === col.id ? "border-brand-500/50 bg-brand-50/60" : "border-slate-200"
                }`}
              >
                <header className="mb-3 flex items-center gap-2 px-1">
                  <span className={`size-2 rounded-full ${col.accent}`} />
                  <h3 className="text-sm font-semibold">{col.label}</h3>
                  <span className="ml-auto rounded-full bg-white px-2 text-xs text-slate-500">{list.length}</span>
                </header>

                <ul className="flex flex-col gap-2">
                  {list.map((task, i) => (
                    <li key={task.id}>
                      {dropTarget?.column === col.id && dropTarget.index === i && dragId !== task.id && <DropLine />}
                      <Card
                        task={task}
                        dragging={dragId === task.id}
                        onDragStart={() => setDragId(task.id)}
                        onDragEnd={() => { setDragId(null); setDropTarget(null); }}
                        onDragOverHalf={(after) => setDropTarget({ column: col.id, index: after ? i + 1 : i })}
                        onRename={(title) => update(task.id, { title })}
                        onDue={(due) => update(task.id, { due: due || undefined })}
                        onDelete={() => remove(task.id)}
                      />
                    </li>
                  ))}
                  {dropTarget?.column === col.id && dropTarget.index === list.length && <DropLine />}
                </ul>

                <AddTask onAdd={(title) => addTask(col.id, title)} />
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function DropLine() {
  return <div className="mb-2 h-0.5 rounded-full bg-brand-500" />;
}

function Card(props: {
  task: Task;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOverHalf: (after: boolean) => void;
  onRename: (title: string) => void;
  onDue: (due: string) => void;
  onDelete: () => void;
}) {
  const { task } = props;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const overdue = task.due && task.column !== "done" && task.due < new Date().toISOString().slice(0, 10);

  function commit() {
    setEditing(false);
    const title = draft.trim();
    if (title && title !== task.title) props.onRename(title);
    else setDraft(task.title);
  }

  return (
    <article
      draggable={!editing}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; props.onDragStart(); }}
      onDragEnd={props.onDragEnd}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        props.onDragOverHalf(e.clientY > rect.top + rect.height / 2);
      }}
      onDoubleClick={() => { setDraft(task.title); setEditing(true); }}
      className={`group relative cursor-grab rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition hover:border-slate-300 hover:shadow active:cursor-grabbing ${
        props.dragging ? "opacity-40" : ""
      }`}
    >
      {editing ? (
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commit(); }
            if (e.key === "Escape") { setDraft(task.title); setEditing(false); }
          }}
          rows={2}
          className="w-full resize-none rounded border border-brand-500 p-1 text-sm outline-none"
        />
      ) : (
        <p className={`pr-6 text-sm break-words ${task.column === "done" ? "text-slate-400 line-through" : ""}`}>{task.title}</p>
      )}

      <footer className="mt-2 flex items-center gap-2 text-xs text-slate-500">
        <span className="size-2 rounded-full" style={{ background: task.color }} />
        <span className="truncate">{task.createdBy}</span>
        <label className={`ml-auto flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 ${overdue ? "bg-red-50 text-red-600" : "hover:bg-slate-100"}`}>
          <CalendarIcon />
          {task.due ? formatDate(task.due) : <span className="opacity-0 transition group-hover:opacity-100">Due</span>}
          <input
            type="date"
            value={task.due ?? ""}
            onChange={(e) => props.onDue(e.target.value)}
            className="sr-only"
            onClick={(e) => (e.currentTarget as HTMLInputElement).showPicker?.()}
          />
        </label>
      </footer>

      <button
        onClick={props.onDelete}
        aria-label="Delete task"
        className="absolute top-2 right-2 rounded p-1 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-red-50 hover:text-red-600 focus:opacity-100"
      >
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </article>
  );
}

function AddTask({ onAdd }: { onAdd: (title: string) => void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const ref = useRef<HTMLInputElement>(null);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-2 rounded-lg px-2 py-2 text-left text-sm text-slate-500 transition hover:bg-white hover:text-slate-800"
      >
        + Add task
      </button>
    );
  }
  return (
    <form
      className="mt-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onAdd(value.trim());
        setValue("");
        ref.current?.focus();
      }}
    >
      <input
        ref={ref}
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => !value && setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        placeholder="What needs doing? Press Enter"
        maxLength={200}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
      />
    </form>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  );
}

function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
