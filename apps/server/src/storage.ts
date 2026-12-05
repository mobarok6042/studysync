import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Binary, MongoClient } from "mongodb";

/** Where each room's Yjs state (one binary blob) is saved. */
export type Storage = {
  name: string;
  load(room: string): Promise<Uint8Array | null>;
  save(room: string, state: Uint8Array): Promise<void>;
};

/** One file per room. Good for local dev or a host with a persistent disk. */
export async function fileStorage(dir: string): Promise<Storage> {
  const root = resolve(dir);
  await mkdir(root, { recursive: true });
  const fileFor = (room: string) => join(root, `${room}.bin`);
  return {
    name: `files in ${root}`,
    async load(room) {
      try {
        return new Uint8Array(await readFile(fileFor(room)));
      } catch {
        return null;
      }
    },
    async save(room, state) {
      // Write to a temp file, then rename, so a crash never leaves half a file.
      const target = fileFor(room);
      await writeFile(`${target}.tmp`, state);
      await rename(`${target}.tmp`, target);
    },
  };
}

type RoomDoc = { _id: string; state: Binary; updatedAt: Date };

/** One document per room. Works on hosts with no disk (e.g. Render's free tier). */
export async function mongoStorage(uri: string, dbName = "studysync"): Promise<Storage> {
  const client = await new MongoClient(uri).connect();
  const rooms = client.db(dbName).collection<RoomDoc>("rooms");
  return {
    name: `MongoDB (${dbName}.rooms)`,
    async load(room) {
      const doc = await rooms.findOne({ _id: room });
      return doc ? new Uint8Array(doc.state.buffer) : null;
    },
    async save(room, state) {
      await rooms.updateOne(
        { _id: room },
        { $set: { state: new Binary(state), updatedAt: new Date() } },
        { upsert: true },
      );
    },
  };
}
