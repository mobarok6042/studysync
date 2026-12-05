// Fill a room with sample content and keep two simulated teammates online.
// Usage: node scripts/seed-demo.mjs <roomId> [seconds]
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

const [roomId = "demo-room", seconds = "120"] = process.argv.slice(2);
const url = process.env.SYNC_URL ?? "ws://localhost:1234";

function connect(user) {
  const doc = new Y.Doc();
  const provider = new HocuspocusProvider({ url, name: roomId, document: doc });
  provider.setAwarenessField("user", user);
  return { doc, provider, synced: new Promise((r) => provider.on("synced", r)) };
}

const sara = connect({ name: "Sara Khan", color: "#ec4899" });
const rafi = connect({ name: "Rafi Ahmed", color: "#0ea5e9" });
await Promise.all([sara.synced, rafi.synced]);

const { doc } = sara;
const tasks = doc.getMap("tasks");
const shapes = doc.getMap("shapes");

if (tasks.size === 0) {
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const rows = [
    ["Read chapter 4: soil chemistry", "todo", 1, "Sara Khan", "#ec4899", day(2)],
    ["Make flashcards for the midterm", "todo", 2, "Rafi Ahmed", "#0ea5e9", day(5)],
    ["Past paper 2024, questions 1-10", "todo", 3, "Sara Khan", "#ec4899"],
    ["Summarise lecture 7 slides", "doing", 1, "Rafi Ahmed", "#0ea5e9", day(1)],
    ["Lab report: nitrogen cycle", "doing", 2, "Sara Khan", "#ec4899", day(3)],
    ["Group plan for the semester", "done", 1, "Rafi Ahmed", "#0ea5e9"],
    ["Collect lecture notes 1-6", "done", 2, "Sara Khan", "#ec4899"],
  ];
  doc.transact(() => {
    rows.forEach(([title, column, order, createdBy, color, due], i) => {
      const t = new Y.Map();
      Object.entries({ title, column, order, createdBy, color, due }).forEach(([k, v]) => v !== undefined && t.set(k, v));
      tasks.set(`demo${i}`, t);
    });
  });
}

if (shapes.size === 0) {
  const add = (id, s) => {
    const m = new Y.Map();
    Object.entries({ z: Date.now(), ...s }).forEach(([k, v]) => m.set(k, v));
    shapes.set(id, m);
  };
  doc.transact(() => {
    add("s1", { type: "note", x: 80, y: 90, w: 200, h: 150, color: "#1e293b", text: "Nitrogen cycle\n\nfixation → nitrification → assimilation → denitrification" });
    add("s2", { type: "rect", x: 360, y: 100, w: 190, h: 90, color: "#3b82f6" });
    add("s3", { type: "ellipse", x: 620, y: 95, w: 170, h: 100, color: "#10b981" });
    add("s4", { type: "note", x: 380, y: 260, w: 190, h: 130, color: "#ef4444", text: "Exam: Tue 10am\nRoom B-204" });
    add("s5", { type: "note", x: 640, y: 260, w: 180, h: 130, color: "#8b5cf6", text: "Ask Prof about Q7 on the past paper" });
    // A hand-drawn arrow between the boxes.
    const pts = [];
    for (let i = 0; i <= 20; i++) pts.push(i * 3.5, Math.sin(i / 3) * 6 + 10);
    pts.push(62, 2, 70, 10, 62, 18);
    add("s6", { type: "pen", x: 555, y: 135, w: 70, h: 20, color: "#1e293b", points: pts });
  });
}

const notes = doc.getXmlFragment("notes");
if (notes.length === 0) {
  const p = (tag, text) => { const el = new Y.XmlElement(tag); el.insert(0, [new Y.XmlText(text)]); return el; };
  const h = (text) => { const el = p("heading", text); el.setAttribute("level", 1); return el; };
  const list = (items) => {
    const ul = new Y.XmlElement("bulletList");
    ul.insert(0, items.map((t) => { const li = new Y.XmlElement("listItem"); li.insert(0, [p("paragraph", t)]); return li; }));
    return ul;
  };
  doc.transact(() => {
    notes.insert(0, [
      h("Midterm revision"),
      p("paragraph", "Shared notes for the soil science group. Add anything you find useful."),
      list(["Soil pH and nutrient availability", "Nitrogen cycle stages", "Cation exchange capacity"]),
    ]);
  });
}

console.log(`Seeded room ${roomId}`);
let t = 0;
const timer = setInterval(() => {
  t += 0.08;
  sara.provider.setAwarenessField("tab", "whiteboard");
  rafi.provider.setAwarenessField("tab", "whiteboard");
  sara.provider.setAwarenessField("pointer", { x: 470 + Math.cos(t) * 40, y: 215 + Math.sin(t) * 15 });
  rafi.provider.setAwarenessField("pointer", { x: 300 + Math.sin(t) * 30, y: 330 + Math.cos(t) * 20 });
}, 100);
setTimeout(() => { clearInterval(timer); sara.provider.destroy(); rafi.provider.destroy(); process.exit(0); }, Number(seconds) * 1000);
