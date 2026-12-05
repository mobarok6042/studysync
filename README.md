# StudySync

**Live demo: https://studysync-tau-blue.vercel.app** (create a room, then open the invite link in a second window)

> The free sync server sleeps when idle, so the first load can take up to a minute.

A real-time collaborative study room. Share one link and your group gets:

- **Task board**: To do / In progress / Done columns with drag and drop, due dates and a progress bar.
- **Shared notes**: a rich-text editor with live, coloured carets showing who is typing where.
- **Whiteboard**: pen, shapes and sticky notes on an infinite pan/zoom canvas, with live cursors and strokes visible *while* they're being drawn.
- **Presence**: avatars of everyone in the room and which tab they're on.
- **Offline-first**: edits made offline are kept in IndexedDB and merged automatically when you reconnect.
- **Per-user undo**: Ctrl+Z undoes *your* changes only, never a teammate's.

No sign-up: pick a name, create a room, share the link.

![Whiteboard with two teammates' live cursors](docs/whiteboard.jpg)

| Task board | Shared notes |
|---|---|
| ![Task board](docs/board.jpg) | ![Shared notes](docs/notes.jpg) |

## How it works

```
 Browser A                     Sync server                     Browser B
┌──────────────┐  WebSocket  ┌────────────────┐  WebSocket  ┌──────────────┐
│ React UI     │◄───────────►│ Hocuspocus     │◄───────────►│ React UI     │
│ Y.Doc (CRDT) │  Yjs updates│ (Node.js)      │             │ Y.Doc (CRDT) │
│ IndexedDB    │  + awareness│ debounced save │             │ IndexedDB    │
└──────────────┘             └───────┬────────┘             └──────────────┘
                                     ▼
                              data/<room>.bin
```

Each room is one **Yjs document** (a CRDT). Every client holds a full copy and edits it locally,
so the UI never waits on the network. Yjs sends small binary updates through the
[Hocuspocus](https://tiptap.dev/docs/hocuspocus) server, and because CRDT merges are
commutative, every client ends up with the same state whatever order the updates arrive in.
There are no locks and no "someone else is editing" conflicts.

| Shared type in the Y.Doc | Used for | Why this type |
|---|---|---|
| `Y.Map<Y.Map>` `tasks` | Board cards | One nested map per card, so two people changing *different fields* of the same card (title vs. column) both win. Order uses fractional indexes, so a move is one write. |
| `Y.XmlFragment` `notes` | Notes | Bound to the Tiptap/ProseMirror editor for character-level merging. |
| `Y.Map<Y.Map>` `shapes` | Whiteboard | One map per shape. Pen points are stored relative to the shape's origin, so moving a stroke is a single `x/y` update. |
| Awareness (not persisted) | Names, colours, active tab, whiteboard pointer, in-progress strokes | Short-lived presence data that shouldn't go into document history. Pointer updates are throttled to one per animation frame. |

The server validates room ids (no path traversal), debounces writes (2 s quiet / 10 s max)
and saves atomically (write temp file, then rename).

## Tech stack

- **Web**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Realtime**: Yjs, `@hocuspocus/provider`, y-indexeddb
- **Editor**: Tiptap 3 with the Collaboration and CollaborationCaret extensions
- **Whiteboard**: hand-written SVG renderer (no canvas library)
- **Server**: Node.js, Hocuspocus 4, MongoDB (or local files) for persistence

## Run it locally

Needs Node.js 20 or newer.

```bash
npm install
cp apps/web/.env.example apps/web/.env.local
npm run dev
```

- Web app: http://localhost:3000
- Sync server: ws://localhost:1234 (health check at http://localhost:1234/health)

To see collaboration on one machine, open the room in a normal window and a private window,
or run a simulated teammate who moves a card, adds a sticky note and waves their cursor:

```bash
npm run bot -- <roomId>                 # one teammate who edits and waves a cursor
node scripts/seed-demo.mjs demo-room    # fills a room with sample content and two teammates
```

## Deploy

The web app and the sync server deploy separately, because serverless platforms such as Vercel
can't hold WebSocket connections open.

1. **Database**: create a free MongoDB Atlas cluster, allow access from anywhere (`0.0.0.0/0`)
   and copy the connection string. The server saves each room as one document in `studysync.rooms`.
   Without `MONGODB_URI` it saves to files in `DATA_DIR` instead, which only lasts on a host with a persistent disk.
2. **Sync server** on Render: *New → Blueprint*, pick this repo, and Render reads [`render.yaml`](render.yaml).
   Paste the Atlas string as `MONGODB_URI` when asked. (The free plan sleeps after 15 idle minutes;
   the first visitor waits about a minute while it wakes, and clients reconnect on their own.)
3. **Web app** on Vercel:
   - Root directory: `apps/web`
   - Environment variable: `NEXT_PUBLIC_SYNC_URL=wss://<your-sync-server-host>`

## Keyboard shortcuts (whiteboard)

| Key | Action |
|---|---|
| V / H / P / R / O / N / E | Select, pan, pen, rectangle, ellipse, sticky note, eraser |
| Space + drag, or scroll | Pan |
| Ctrl + scroll / pinch | Zoom |
| Double-click empty canvas | New sticky note |
| Delete | Delete the selected shape |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo (your changes only) |

## Roadmap

- [ ] Accounts (Better Auth) and private rooms with invite tokens checked in `onAuthenticate`
- [ ] Version history (Yjs snapshots) with "restore this version"
- [ ] Pomodoro timer synced across the room
- [ ] Export the whiteboard to PNG and the notes to Markdown
- [ ] Playwright test that opens two browsers and checks they converge
