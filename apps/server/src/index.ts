import { Server } from "@hocuspocus/server";
import { Database } from "@hocuspocus/extension-database";
import { fileStorage, mongoStorage } from "./storage.js";

const PORT = Number(process.env.PORT ?? 1234);
// Room ids come from the client, so only allow a safe character set (no path traversal).
const ROOM_ID = /^[A-Za-z0-9_-]{4,64}$/;

// Use MongoDB when MONGODB_URI is set, otherwise local files.
const storage = process.env.MONGODB_URI
  ? await mongoStorage(process.env.MONGODB_URI, process.env.MONGODB_DB)
  : await fileStorage(process.env.DATA_DIR ?? "data");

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
      // Rejecting with null tells Hocuspocus the request is handled.
      throw null;
    }
  },

  extensions: [
    new Database({
      fetch: ({ documentName }) => storage.load(documentName),
      store: ({ documentName, state }) => storage.save(documentName, state),
    }),
  ],
});

await server.listen();
console.log(`StudySync sync server on port ${PORT}, saving to ${storage.name}`);
