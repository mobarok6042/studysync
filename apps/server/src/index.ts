import { Server } from "@hocuspocus/server";
import { Database } from "@hocuspocus/extension-database";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";

const PORT = Number(process.env.PORT ?? 1234);
const DATA_DIR = resolve(process.env.DATA_DIR ?? "data");
// Room ids come from the client, so only allow a safe character set (no path traversal).
const ROOM_ID = /^[A-Za-z0-9_-]{4,64}$/;

await mkdir(DATA_DIR, { recursive: true });
const fileFor = (room: string) => join(DATA_DIR, `${room}.bin`);

const server = new Server({
  port: PORT,
  // Wait for a quiet moment before writing, but never longer than 10s.
  debounce: 2000,
  maxDebounce: 10000,

  async onConnect({ documentName }) {
    if (!ROOM_ID.test(documentName)) {
      throw new Error(`Invalid room id: ${documentName}`);
    }
  },

  async onRequest({ request, response }) {
    // Health check for hosting platforms (Render, Fly, Railway...).
    if (request.url === "/health") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      // Returning a rejected promise tells Hocuspocus the request is handled.
      throw null;
    }
  },

  extensions: [
    new Database({
      // Load the saved Yjs state for a room, or start empty.
      async fetch({ documentName }) {
        try {
          return new Uint8Array(await readFile(fileFor(documentName)));
        } catch {
          return null;
        }
      },
      // Save atomically: write to a temp file, then rename over the old one.
      async store({ documentName, state }) {
        const target = fileFor(documentName);
        const tmp = `${target}.tmp`;
        await writeFile(tmp, state);
        await rename(tmp, target);
      },
    }),
  ],
});

await server.listen();
console.log(`StudySync sync server on ws://localhost:${PORT} (data in ${DATA_DIR})`);
