// Simulated second collaborator, for testing sync from the command line.
// Usage: node scripts/bot.mjs <roomId> [seconds]
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

const [roomId, seconds = "20"] = process.argv.slice(2);
const doc = new Y.Doc();
const provider = new HocuspocusProvider({ url: process.env.SYNC_URL ?? "ws://localhost:1234", name: roomId, document: doc });
provider.setAwarenessField("user", { name: "Bob (bot)", color: "#10b981" });
provider.setAwarenessField("tab", "whiteboard");

await new Promise((r) => provider.on("synced", r));
const tasks = doc.getMap("tasks");
console.log("Bob sees tasks:", Object.values(tasks.toJSON()).map((t) => `${t.title} [${t.column}]`));

// Move the first task to "In progress" and add a task of our own.
const first = [...tasks.values()].sort((a, b) => a.get("order") - b.get("order"))[0];
doc.transact(() => {
  first?.set("column", "doing");
  const t = new Y.Map();
  t.set("title", "Bob: summarise lecture slides");
  t.set("column", "todo");
  t.set("order", 99);
  t.set("createdBy", "Bob (bot)");
  t.set("color", "#10b981");
  tasks.set("bob" + Date.now(), t);
});

// Drop a sticky note on the whiteboard and wander the cursor around.
const note = new Y.Map();
Object.entries({ type: "note", x: 120, y: 120, w: 200, h: 140, color: "#10b981", z: Date.now(), text: "Hi from Bob!\nThis note came from another client." })
  .forEach(([k, v]) => note.set(k, v));
doc.getMap("shapes").set("bobnote", note);

let t = 0;
const timer = setInterval(() => {
  t += 0.15;
  provider.setAwarenessField("pointer", { x: 420 + Math.cos(t) * 120, y: 260 + Math.sin(t) * 80 });
}, 50);

setTimeout(() => { clearInterval(timer); provider.destroy(); process.exit(0); }, Number(seconds) * 1000);
