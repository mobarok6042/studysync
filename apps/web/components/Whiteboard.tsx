"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import { newId } from "@/lib/ids";
import { usePeers, useRoom, useYSnapshot } from "@/lib/room";

type ShapeType = "pen" | "rect" | "ellipse" | "note";
type Shape = {
  id: string;
  type: ShapeType;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  z: number;
  /** Pen only: flat [x0, y0, x1, y1, ...] relative to (x, y), so moving a stroke is one update. */
  points?: number[];
  /** Sticky note only. */
  text?: string;
};
type Tool = "select" | "hand" | "pen" | "rect" | "ellipse" | "note" | "eraser";
type View = { ox: number; oy: number; scale: number };
type Point = { x: number; y: number };

type Gesture =
  | { kind: "pan"; sx: number; sy: number; ox: number; oy: number }
  | { kind: "move"; id: string; start: Point; x0: number; y0: number }
  | { kind: "resize"; id: string; start: Point; w0: number; h0: number }
  | { kind: "draw" }
  | { kind: "box"; type: "rect" | "ellipse" | "note"; start: Point }
  | { kind: "erase" };

type Draft = { kind: "pen"; points: number[] } | { kind: "box"; type: "rect" | "ellipse" | "note"; a: Point; b: Point };

const COLORS = ["#1e293b", "#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6"];
const NOTE_FILL: Record<string, string> = {
  "#1e293b": "#fef9c3",
  "#ef4444": "#fee2e2",
  "#f59e0b": "#ffedd5",
  "#10b981": "#dcfce7",
  "#3b82f6": "#dbeafe",
  "#8b5cf6": "#ede9fe",
};
const DEFAULT_SIZE: Record<"rect" | "ellipse" | "note", { w: number; h: number }> = {
  rect: { w: 160, h: 100 },
  ellipse: { w: 140, h: 100 },
  note: { w: 180, h: 160 },
};

const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode }[] = [
  { id: "select", label: "Select & move", key: "V", icon: <path d="M5 3l14 8-6 2-3 6z" /> },
  { id: "hand", label: "Pan", key: "H", icon: <path d="M8 13V5.5a1.5 1.5 0 013 0V12m0-1V4.5a1.5 1.5 0 013 0V12m0-6.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L3.5 15a1.5 1.5 0 012.5-1.6L8 16" /> },
  { id: "pen", label: "Pen", key: "P", icon: <path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3" /> },
  { id: "rect", label: "Rectangle", key: "R", icon: <rect x="4" y="6" width="16" height="12" rx="2" /> },
  { id: "ellipse", label: "Ellipse", key: "O", icon: <ellipse cx="12" cy="12" rx="8" ry="6" /> },
  { id: "note", label: "Sticky note", key: "N", icon: <path d="M5 4h14v10l-6 6H5zM13 20v-6h6" /> },
  { id: "eraser", label: "Eraser", key: "E", icon: <path d="M8 20h12M5 15l8-8 5 5-6 6H8z" /> },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function Whiteboard() {
  const { doc, provider } = useRoom();
  const shapesMap = useMemo(() => doc.getMap<Y.Map<unknown>>("shapes"), [doc]);
  const shapesObj = useYSnapshot<Record<string, Omit<Shape, "id">>>(shapesMap);
  const shapes = useMemo(
    () =>
      Object.entries(shapesObj)
        .map(([id, s]) => ({ ...s, id }) as Shape)
        .sort((a, b) => a.z - b.z),
    [shapesObj],
  );
  const peers = usePeers();
  const others = peers.filter((p) => !p.isSelf);

  // Undo only tracks local changes (origin null), so you never undo a teammate's work.
  const undo = useMemo(() => new Y.UndoManager(shapesMap), [shapesMap]);
  useEffect(() => () => undo.destroy(), [undo]);

  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]!);
  const [view, setView] = useState<View>({ ox: 0, oy: 0, scale: 1 });
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const penPoints = useRef<number[]>([]);
  const viewRef = useRef(view);
  viewRef.current = view;

  // ---------- Coordinates ----------
  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const r = wrapRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.ox) / v.scale, y: (clientY - r.top - v.oy) / v.scale };
  }, []);

  // ---------- Presence (throttled to one update per frame) ----------
  const pendingPresence = useRef<{ pointer?: Point | null; draft?: { points: number[]; color: string } | null }>({});
  const frame = useRef<number | null>(null);
  const sendPresence = useCallback(
    (patch: typeof pendingPresence.current) => {
      Object.assign(pendingPresence.current, patch);
      if (frame.current !== null) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        for (const [k, v] of Object.entries(pendingPresence.current)) provider.setAwarenessField(k, v);
        pendingPresence.current = {};
      });
    },
    [provider],
  );
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      provider.setAwarenessField("pointer", null);
      provider.setAwarenessField("draft", null);
    },
    [provider],
  );

  // ---------- Y.Doc writes ----------
  const createShape = useCallback(
    (shape: Omit<Shape, "id" | "z">) => {
      const id = newId();
      const m = new Y.Map<unknown>();
      undo.stopCapturing();
      doc.transact(() => {
        for (const [k, v] of Object.entries(shape)) if (v !== undefined) m.set(k, v);
        m.set("z", Date.now());
        shapesMap.set(id, m);
      });
      return id;
    },
    [doc, shapesMap, undo],
  );

  const patchShape = useCallback(
    (id: string, fields: Partial<Shape>) => {
      const m = shapesMap.get(id);
      if (!m) return;
      doc.transact(() => {
        for (const [k, v] of Object.entries(fields)) m.set(k, v);
      });
    },
    [doc, shapesMap],
  );

  const deleteShape = useCallback(
    (id: string) => {
      undo.stopCapturing();
      shapesMap.delete(id);
      setSelected((s) => (s === id ? null : s));
      setEditing((s) => (s === id ? null : s));
    },
    [shapesMap, undo],
  );

  // Drop the selection if someone else deletes the shape.
  useEffect(() => {
    if (selected && !shapesObj[selected]) setSelected(null);
    if (editing && !shapesObj[editing]) setEditing(null);
  }, [shapesObj, selected, editing]);

  // ---------- Pointer handling ----------
  function eraseAt(clientX: number, clientY: number) {
    const el = document.elementFromPoint(clientX, clientY)?.closest("[data-shape-id]");
    const id = el?.getAttribute("data-shape-id");
    if (id) deleteShape(id);
  }

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    const target = e.target as Element;
    if (target.closest("textarea")) return;
    if (e.button === 2) return;
    if (editing) setEditing(null);
    svgRef.current!.setPointerCapture(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);
    const shapeId = target.closest("[data-shape-id]")?.getAttribute("data-shape-id") ?? null;
    const handleId = target.closest("[data-handle]")?.getAttribute("data-handle") ?? null;

    if (e.button === 1 || tool === "hand" || spaceHeld) {
      gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy };
      return;
    }

    switch (tool) {
      case "select": {
        undo.stopCapturing();
        if (handleId) {
          const s = shapesObj[handleId]!;
          gesture.current = { kind: "resize", id: handleId, start: p, w0: s.w, h0: s.h };
        } else if (shapeId) {
          const s = shapesObj[shapeId]!;
          setSelected(shapeId);
          gesture.current = { kind: "move", id: shapeId, start: p, x0: s.x, y0: s.y };
        } else {
          setSelected(null);
          gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy };
        }
        break;
      }
      case "pen":
        penPoints.current = [p.x, p.y];
        gesture.current = { kind: "draw" };
        setDraft({ kind: "pen", points: penPoints.current });
        break;
      case "rect":
      case "ellipse":
      case "note":
        gesture.current = { kind: "box", type: tool, start: p };
        setDraft({ kind: "box", type: tool, a: p, b: p });
        break;
      case "eraser":
        gesture.current = { kind: "erase" };
        eraseAt(e.clientX, e.clientY);
        break;
    }
  }

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const p = toWorld(e.clientX, e.clientY);
    sendPresence({ pointer: p });
    const g = gesture.current;
    if (!g) return;

    switch (g.kind) {
      case "pan":
        setView((v) => ({ ...v, ox: g.ox + e.clientX - g.sx, oy: g.oy + e.clientY - g.sy }));
        break;
      case "move":
        patchShape(g.id, { x: g.x0 + p.x - g.start.x, y: g.y0 + p.y - g.start.y });
        break;
      case "resize":
        patchShape(g.id, { w: Math.max(40, g.w0 + p.x - g.start.x), h: Math.max(30, g.h0 + p.y - g.start.y) });
        break;
      case "draw": {
        const pts = penPoints.current;
        const lx = pts[pts.length - 2]!;
        const ly = pts[pts.length - 1]!;
        // Skip points closer than ~2 screen px to keep strokes small.
        if (Math.hypot(p.x - lx, p.y - ly) * view.scale < 2) return;
        pts.push(p.x, p.y);
        setDraft({ kind: "pen", points: [...pts] });
        sendPresence({ draft: { points: [...pts], color } });
        break;
      }
      case "box":
        setDraft({ kind: "box", type: g.type, a: g.start, b: p });
        break;
      case "erase":
        eraseAt(e.clientX, e.clientY);
        break;
    }
  }

  function onPointerUp(e: React.PointerEvent<SVGSVGElement>) {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;

    if (g.kind === "draw") {
      const pts = penPoints.current;
      if (pts.length >= 2) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < pts.length; i += 2) {
          minX = Math.min(minX, pts[i]!); maxX = Math.max(maxX, pts[i]!);
          minY = Math.min(minY, pts[i + 1]!); maxY = Math.max(maxY, pts[i + 1]!);
        }
        const rel = pts.map((v, i) => Math.round((i % 2 === 0 ? v - minX : v - minY) * 10) / 10);
        createShape({ type: "pen", x: minX, y: minY, w: maxX - minX, h: maxY - minY, color, points: rel });
      }
      penPoints.current = [];
      sendPresence({ draft: null });
    }

    if (g.kind === "box") {
      const p = toWorld(e.clientX, e.clientY);
      let x = Math.min(g.start.x, p.x), y = Math.min(g.start.y, p.y);
      let w = Math.abs(p.x - g.start.x), h = Math.abs(p.y - g.start.y);
      // A plain click drops a default-sized shape centred on the pointer.
      if (w < 8 && h < 8) {
        ({ w, h } = DEFAULT_SIZE[g.type]);
        x = p.x - w / 2;
        y = p.y - h / 2;
      }
      const id = createShape({ type: g.type, x, y, w, h, color, text: g.type === "note" ? "" : undefined });
      setTool("select");
      setSelected(id);
      if (g.type === "note") setEditing(id);
    }

    setDraft(null);
  }

  function onDoubleClick(e: React.MouseEvent<SVGSVGElement>) {
    if (tool !== "select") return;
    const id = (e.target as Element).closest("[data-shape-id]")?.getAttribute("data-shape-id");
    if (id && shapesObj[id]?.type === "note") {
      setEditing(id);
    } else if (!id) {
      // Double-click on empty canvas: drop a sticky note there.
      const p = toWorld(e.clientX, e.clientY);
      const { w, h } = DEFAULT_SIZE.note;
      const newNote = createShape({ type: "note", x: p.x - w / 2, y: p.y - h / 2, w, h, color, text: "" });
      setSelected(newNote);
      setEditing(newNote);
    }
  }

  // ---------- Zoom (Ctrl/⌘ + wheel or pinch) and pan (wheel) ----------
  useEffect(() => {
    const el = wrapRef.current!;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest("textarea")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const sx = e.clientX - r.left, sy = e.clientY - r.top;
      setView((v) => {
        if (e.ctrlKey || e.metaKey) {
          const scale = clamp(v.scale * Math.exp(-e.deltaY * 0.01), 0.2, 4);
          const k = scale / v.scale;
          return { scale, ox: sx - (sx - v.ox) * k, oy: sy - (sy - v.oy) * k };
        }
        return { ...v, ox: v.ox - e.deltaX, oy: v.oy - e.deltaY };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  function zoomBy(factor: number) {
    const r = wrapRef.current!.getBoundingClientRect();
    const sx = r.width / 2, sy = r.height / 2;
    setView((v) => {
      const scale = clamp(v.scale * factor, 0.2, 4);
      const k = scale / v.scale;
      return { scale, ox: sx - (sx - v.ox) * k, oy: sy - (sy - v.oy) * k };
    });
  }

  function fitToContent() {
    const r = wrapRef.current!.getBoundingClientRect();
    if (!shapes.length) return setView({ ox: 0, oy: 0, scale: 1 });
    const minX = Math.min(...shapes.map((s) => s.x)), minY = Math.min(...shapes.map((s) => s.y));
    const maxX = Math.max(...shapes.map((s) => s.x + s.w)), maxY = Math.max(...shapes.map((s) => s.y + s.h));
    const pad = 80;
    const scale = clamp(Math.min(r.width / (maxX - minX + pad * 2), r.height / (maxY - minY + pad * 2)), 0.2, 2);
    setView({
      scale,
      ox: r.width / 2 - ((minX + maxX) / 2) * scale,
      oy: r.height / 2 - ((minY + maxY) / 2) * scale,
    });
  }

  // ---------- Keyboard shortcuts ----------
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) undo.redo(); else undo.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); undo.redo(); return; }
      if (mod) return;
      if (e.key === " ") { e.preventDefault(); setSpaceHeld(true); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && selected) { deleteShape(selected); return; }
      if (e.key === "Escape") { setSelected(null); setEditing(null); return; }
      const t = TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
      if (t) setTool(t.id);
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === " ") setSpaceHeld(false); };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [undo, selected, deleteShape]);

  // Changing the colour while a shape is selected recolours it.
  function pickColor(c: string) {
    setColor(c);
    if (selected) { undo.stopCapturing(); patchShape(selected, { color: c }); }
  }

  const cursor =
    spaceHeld || tool === "hand" ? (gesture.current?.kind === "pan" ? "grabbing" : "grab")
    : tool === "select" ? "default"
    : tool === "eraser" ? "cell"
    : "crosshair";

  const selShape = selected ? shapes.find((s) => s.id === selected) : undefined;
  const grid = 24 * view.scale;

  return (
    <div
      ref={wrapRef}
      className="absolute inset-0 overflow-hidden bg-slate-50 select-none"
      style={{
        backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)",
        backgroundSize: `${grid}px ${grid}px`,
        backgroundPosition: `${view.ox}px ${view.oy}px`,
      }}
      onPointerLeave={() => sendPresence({ pointer: null })}
    >
      <svg
        ref={svgRef}
        className="absolute inset-0 h-full w-full touch-none"
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
      >
        <defs>
          <filter id="note-shadow" x="-10%" y="-10%" width="130%" height="140%">
            <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#0f172a" floodOpacity="0.12" />
          </filter>
        </defs>
        <g transform={`translate(${view.ox} ${view.oy}) scale(${view.scale})`}>
          {shapes.map((s) => (
            <ShapeView
              key={s.id}
              shape={s}
              interactive={tool === "select" || tool === "eraser"}
              editing={editing === s.id}
              onText={(text) => patchShape(s.id, { text })}
              onDoneEditing={() => setEditing(null)}
            />
          ))}

          {/* Other people's in-progress strokes */}
          {others.map((p) =>
            p.draft && p.draft.points.length >= 2 ? (
              <path key={p.clientId} d={penPath(p.draft.points)} stroke={p.draft.color} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={0.6} pointerEvents="none" />
            ) : null,
          )}

          {/* My in-progress shape */}
          {draft?.kind === "pen" && (
            <path d={penPath(draft.points)} stroke={color} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />
          )}
          {draft?.kind === "box" && <BoxDraft draft={draft} color={color} />}

          {/* Selection outline + resize handle */}
          {selShape && tool === "select" && (
            <g pointerEvents="none">
              <rect
                x={selShape.x - 6} y={selShape.y - 6} width={selShape.w + 12} height={selShape.h + 12}
                fill="none" stroke="#6366f1" strokeWidth={1.5 / view.scale} strokeDasharray={`${4 / view.scale} ${3 / view.scale}`} rx={4}
              />
              {selShape.type !== "pen" && (
                <rect
                  data-handle={selShape.id}
                  pointerEvents="all"
                  x={selShape.x + selShape.w + 6 - 5 / view.scale} y={selShape.y + selShape.h + 6 - 5 / view.scale}
                  width={10 / view.scale} height={10 / view.scale}
                  fill="#fff" stroke="#6366f1" strokeWidth={1.5 / view.scale} style={{ cursor: "nwse-resize" }}
                />
              )}
            </g>
          )}
        </g>
      </svg>

      {/* Live cursors */}
      {others.map((p) =>
        p.pointer && p.tab === "whiteboard" ? (
          <div
            key={p.clientId}
            className="pointer-events-none absolute top-0 left-0 z-20 transition-transform duration-75 ease-linear"
            style={{ transform: `translate(${p.pointer.x * view.scale + view.ox}px, ${p.pointer.y * view.scale + view.oy}px)` }}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" className="drop-shadow">
              <path d="M2 2l5.5 14 2-6 6-2z" fill={p.user.color} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            <span className="ml-3 rounded-md px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-white shadow" style={{ background: p.user.color }}>
              {p.user.name}
            </span>
          </div>
        ) : null,
      )}

      {/* Toolbar */}
      <div className="absolute top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1.5 shadow-lg backdrop-blur">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            title={`${t.label} (${t.key})`}
            aria-label={t.label}
            aria-pressed={tool === t.id}
            onClick={() => setTool(t.id)}
            className={`grid size-9 place-items-center rounded-lg transition ${tool === t.id ? "bg-brand-100 text-brand-700" : "text-slate-600 hover:bg-slate-100"}`}
          >
            <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              {t.icon}
            </svg>
          </button>
        ))}
        <span className="mx-1 h-6 w-px bg-slate-200" />
        {COLORS.map((c) => (
          <button
            key={c}
            aria-label={`Colour ${c}`}
            aria-pressed={color === c}
            onClick={() => pickColor(c)}
            className={`size-6 rounded-full border-2 transition ${color === c ? "scale-110 border-white ring-2 ring-brand-500" : "border-white hover:scale-110"}`}
            style={{ background: c }}
          />
        ))}
        <span className="mx-1 h-6 w-px bg-slate-200" />
        <IconButton label="Undo (Ctrl+Z)" onClick={() => undo.undo()}><path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" /></IconButton>
        <IconButton label="Redo (Ctrl+Shift+Z)" onClick={() => undo.redo()}><path d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" /></IconButton>
        {selected && (
          <IconButton label="Delete selected (Del)" onClick={() => deleteShape(selected)} danger>
            <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
          </IconButton>
        )}
      </div>

      {/* Zoom controls */}
      <div className="absolute right-3 bottom-3 z-30 flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 text-sm shadow-lg backdrop-blur">
        <IconButton label="Zoom out" onClick={() => zoomBy(1 / 1.2)}><path d="M5 12h14" /></IconButton>
        <button onClick={() => setView((v) => ({ ...v, scale: 1 }))} className="w-14 rounded-lg py-1.5 text-center text-xs font-medium text-slate-600 hover:bg-slate-100" title="Reset zoom">
          {Math.round(view.scale * 100)}%
        </button>
        <IconButton label="Zoom in" onClick={() => zoomBy(1.2)}><path d="M12 5v14M5 12h14" /></IconButton>
        <IconButton label="Fit to content" onClick={fitToContent}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></IconButton>
      </div>

      {shapes.length === 0 && !draft && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center text-slate-400">
          <div>
            <p className="font-medium text-slate-500">An empty canvas, shared with everyone in the room</p>
            <p className="mt-1 text-sm">Draw with the pen, drop shapes and sticky notes, or double-click with Select to add a note.</p>
            <p className="mt-1 text-xs">Scroll to pan · Ctrl + scroll to zoom · hold Space to drag</p>
          </div>
        </div>
      )}
    </div>
  );
}

function ShapeView({
  shape: s,
  interactive,
  editing,
  onText,
  onDoneEditing,
}: {
  shape: Shape;
  interactive: boolean;
  editing: boolean;
  onText: (text: string) => void;
  onDoneEditing: () => void;
}) {
  const pe = interactive ? undefined : "none";
  switch (s.type) {
    case "pen": {
      const d = penPath(s.points ?? []);
      return (
        <g data-shape-id={s.id} transform={`translate(${s.x} ${s.y})`} pointerEvents={pe}>
          {/* Wide invisible stroke makes thin lines easy to click */}
          <path d={d} stroke="transparent" strokeWidth={14} fill="none" strokeLinecap="round" />
          <path d={d} stroke={s.color} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    }
    case "rect":
      return <rect data-shape-id={s.id} pointerEvents={pe} x={s.x} y={s.y} width={s.w} height={s.h} rx={10} fill={`${s.color}14`} stroke={s.color} strokeWidth={2.5} />;
    case "ellipse":
      return <ellipse data-shape-id={s.id} pointerEvents={pe} cx={s.x + s.w / 2} cy={s.y + s.h / 2} rx={s.w / 2} ry={s.h / 2} fill={`${s.color}14`} stroke={s.color} strokeWidth={2.5} />;
    case "note":
      return (
        <g data-shape-id={s.id} pointerEvents={pe}>
          <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={6} fill={NOTE_FILL[s.color] ?? "#fef9c3"} filter="url(#note-shadow)" />
          <foreignObject x={s.x} y={s.y} width={s.w} height={s.h}>
            {editing ? (
              <textarea
                autoFocus
                defaultValue={s.text ?? ""}
                onChange={(e) => onText(e.target.value)}
                onBlur={onDoneEditing}
                onKeyDown={(e) => e.key === "Escape" && (e.currentTarget as HTMLTextAreaElement).blur()}
                placeholder="Type a note…"
                className="h-full w-full resize-none bg-transparent p-3 text-[15px] leading-snug text-slate-800 outline-none placeholder:text-slate-400"
              />
            ) : (
              <div className="h-full w-full overflow-hidden p-3 text-[15px] leading-snug break-words whitespace-pre-wrap text-slate-800">
                {s.text || <span className="text-slate-400">Double-click to edit</span>}
              </div>
            )}
          </foreignObject>
        </g>
      );
  }
}

function BoxDraft({ draft, color }: { draft: Extract<Draft, { kind: "box" }>; color: string }) {
  const x = Math.min(draft.a.x, draft.b.x), y = Math.min(draft.a.y, draft.b.y);
  const w = Math.abs(draft.b.x - draft.a.x), h = Math.abs(draft.b.y - draft.a.y);
  const common = { stroke: color, strokeWidth: 2, strokeDasharray: "6 4", fill: `${color}10`, pointerEvents: "none" as const };
  return draft.type === "ellipse" ? (
    <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...common} />
  ) : (
    <rect x={x} y={y} width={w} height={h} rx={draft.type === "note" ? 6 : 10} {...common} />
  );
}

function IconButton({ label, onClick, children, danger }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`grid size-9 place-items-center rounded-lg transition ${danger ? "text-red-600 hover:bg-red-50" : "text-slate-600 hover:bg-slate-100"}`}
    >
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  );
}

/** Smooth a flat point list into an SVG path using quadratic curves through midpoints. */
function penPath(pts: number[]) {
  if (pts.length < 2) return "";
  if (pts.length < 6) return `M${pts[0]} ${pts[1]} L${pts[pts.length - 2]} ${pts[pts.length - 1]! + 0.01}`;
  let d = `M${pts[0]} ${pts[1]}`;
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = (pts[i]! + pts[i + 2]!) / 2;
    const my = (pts[i + 1]! + pts[i + 3]!) / 2;
    d += ` Q${pts[i]} ${pts[i + 1]} ${mx} ${my}`;
  }
  return d + ` L${pts[pts.length - 2]} ${pts[pts.length - 1]}`;
}
