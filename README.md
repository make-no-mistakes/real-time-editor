# Shared Draft

A plain-text collaborative editor built for learning and a resume demonstration.
Only non-sensitive sample content belongs here: anyone with a document link can edit.

**[Open the live HTTPS demo](https://shared-draft-mnm-20261210.centralindia.cloudapp.azure.com)**

Create a draft, copy its link into another browser profile, and type in both.
Disconnect one profile temporarily to demonstrate pending edits and convergence.

- [Final plan and review](PLAN.md)
- [Learning guide and interview questions](LEARNING.md)
- [Measured benchmark](BENCHMARK.md)
- [Verification results and fixes](VERIFICATION.md)
- [Azure deployment and operations](DEPLOYMENT.md)
- [Original requirements](info.md)

## Delivered MVP

- Shareable document creation with persistent Yjs state.
- Concurrent plain-text edits, presence, remote cursors and local undo.
- Temporary offline editing, automatic reconnect and explicit pending/save states.
- Database acknowledgements, bounded inputs and visible failure handling.
- Multi-client/browser tests, process-crash recovery, CI and a live Azure demo.

## Document usability

- **Back to home:** the editor header returns to the home page and its recent
  documents list. Pending edits retain the browser's leave-page warning; wait
  for Saved to server before leaving.
- **Shared titles:** Rename submits a 1..120-character title to the same Yjs
  document/save pipeline as body edits. Concurrent renames resolve to one whole
  title, not a combination of words. Existing links remain valid.
- **Recent on this browser:** keeps up to 30 searchable links and cached titles
  in this browser profile. Removing a recent link does not delete server data.
  Other tabs refresh automatically; other devices do not share this list.
  Blocked/corrupt browser storage is reported and can be reset explicitly.
- **Import .txt:** creates a new shared document with its title/body persisted
  together. Accepts UTF-8 (optional BOM), normalizes CRLF/CR to LF, and rejects
  binary controls, invalid encoding, files over 400,000 bytes or text over
  100,000 UTF-16 code units. A filename supplies the initial title (up to 120).
  Create/import controls align on larger screens and stack on narrow screens.
  Import supports Tab/Enter, a visible focus ring and the native file picker.
- **Download .txt:** downloads the entire current body, even offscreen or
  unsaved/offline text, with a sanitized title-based filename. This is a local
  snapshot, not an ACK or a CRDT backup; it does not clear pending changes.
- **Find / Replace:** opens CodeMirror's search panel (also Ctrl/Cmd+F).
  Replace operations synchronize like ordinary edits.
- **Undo / Redo:** buttons and keyboard shortcuts share one Yjs history for
  local body edits. They do not roll back remote contributions or title renames.
  Initial imported content is not an edit in your new tab's undo history.
- **Autosave guidance:** the editor explains that no manual Save button is
  needed and that a local download is distinct from a durable server save.

## Local development

Requires [Node.js 24 LTS](https://nodejs.org/en/download) (24.18+).
No external database is needed.

```powershell
npm ci
npm run dev:server
# In another terminal:
npm run dev
```

Open the Vite URL. For a production-style local run:

```powershell
npm run build
npm start
```

Open http://127.0.0.1:3000. SQLite is stored in `data/editor.sqlite`.
`DATABASE_PATH`, `HOST`, and `PORT` configure the backend. Defaults bind only
to loopback. Keep the database on a local persistent disk, not a network share.

## Implementation boundaries

TypeScript, React, CodeMirror, Yjs, Node.js, WebSockets and SQLite. Single backend
process. No authentication, rich text, history, or optional extensions.
Temporary offline editing applies only to an already-open tab. Unsaved edits do
not survive closing/reloading it. Saved means SQLite committed on the server,
not merely sent over the network, and is not a disk-loss/backup guarantee.

## Synchronization and failure behavior

The server sends persisted Yjs state on every connection. The client merges that
state and submits its full CRDT state, including edits made while disconnected.
Online edits then use incremental updates. Yjs makes duplicate delivery safe.

Each local transaction receives a sequence number. The server acknowledges it
only after merging into a candidate document and committing SQLite state.
The UI shows Saved only after the handshake ACK and when no newer local
transactions remain pending. A rejected write is neither broadcast nor saved.
Connection loss triggers capped exponential reconnect with jitter; pending
edits remain in memory. An explicit browser offline event closes the socket.
The UI warns before unloading pending work and displays errors with a retry
button. Permanent validation/size failures require correcting or copying the
text, not repeated automatic retries.

Presence uses Yjs awareness and relative cursor positions. Names are chosen per
tab and are not authenticated identities. All collaborator highlights use the
application accent and display names. Presence is removed on disconnect and is
never persisted. A 15-second ping/pong cycle detects dead connections.

Limits: 100 documents, 100,000 visible characters / 1 MiB CRDT state per document,
10 peers per document, 50 total WebSockets, 120 messages/second per connection,
and 10 new documents/minute globally. These keep a small public demo bounded;
they are not production-grade abuse prevention.

## Verification

```powershell
npm run build
npm test
npx playwright install chromium
npm run test:e2e
npm run benchmark
```

Tests use temporary databases, actual WebSockets and isolated browser contexts.
The restart test kills a separate backend process after a save acknowledgement,
then verifies persisted data and automatic reconnection. Injected disk failures
and rejected input intentionally produce error logs during tests.
