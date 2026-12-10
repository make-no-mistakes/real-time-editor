# Real-time collaborative editor: implementation plan

Status: finalized after one review; all six MVP milestones implemented and
verified. See [verification results](VERIFICATION.md) and [live deployment](DEPLOYMENT.md).

## Goal and scope

Deliver the plain-text MVP in `info.md` for learning and a resume demonstration:
shareable documents, simultaneous editing, collaborator presence and cursors,
durable storage, temporary offline editing, explicit synchronization status,
automated verification, a measured benchmark, and a public demo.

Excluded: rich text, authentication/private documents, history/restore,
comments, organizations, billing, multi-region operation, a custom CRDT,
full offline startup, and optional load-testing improvements.

## Design

- TypeScript for browser, backend, protocol, tests, and benchmark.
- React and Vite for the UI; CodeMirror 6 and `y-codemirror.next` for editing.
- Yjs for the established sequence CRDT; `y-protocols` awareness for presence.
- Node.js 24 LTS, `ws`, and built-in SQLite for a single-instance backend.
- One origin serves the UI, document HTTP API, and WebSocket endpoint.
- An opaque random document ID in the share URL grants editing access.
- Persist complete binary Yjs state, not just rendered text, in SQLite.
- Clients retain edits in their live Y.Doc while disconnected and reconcile
  state on reconnect. Closing/reloading an unsaved offline tab can lose edits.
- Track local update sequence numbers and acknowledge them after persistence.
- Server applies changes to a candidate document, commits its binary state,
  then acknowledges/broadcasts. Failed writes never mutate accepted room state.
- Reconnect exchanges full CRDT state (including deletion information), then
  awaits a persistence acknowledgement covering the client's sequence number.
- SQLite uses a local disk, rollback journaling and FULL synchronous commits.
  Exactly one backend process owns the database.
- Presence is ephemeral, not stored; the server cleans up disconnected peers.
- Limit document/frame sizes and room/client counts. Validate messages at the
  boundary. Rate-limit writes and creation; reject errors visibly.
- A heartbeat closes dead sockets and stale awareness is removed on disconnect.
- Use a single small Azure Linux VM, local persistent disk, systemd, and Caddy
  HTTPS. Do not use network-mounted SQLite or ephemeral container storage.

## Commit-sized tasks

1. Final plan, review findings, learning guide, and repository setup.
2. TypeScript foundation, HTTP API, SQLite storage, document UI, single-user editing.
3. WebSocket CRDT synchronization, collaborator presence, remote cursors.
4. Reconnection, explicit pending/saved states, and failure handling.
5. Multi-client/browser tests, persistence/restart tests, reproducible benchmark,
   CI, and fixes for observed defects.
6. Minimal Azure VM deployment configuration, operations guide, and demo checks.

Each task gets a separate commit. The repository will be public at
`make-no-mistakes/real-time-editor` after personal GitHub authentication.

## Verification

- Build and strict type checking.
- Concurrent insert/delete convergence, disconnected and online editing merge.
- HTTP create/open, stored state reopening, process restart after save.
- Presence/cursor rendering and disconnect cleanup in multiple browser contexts.
- Fail storage writes and confirm no saved acknowledgement is emitted.
- Benchmark specifies document size, client count, edit rate, latency definition,
  percentiles, environment, and limits of its claims.
- Deployment health, two-client convergence, and restart/reopen smoke checks.

## Review findings and resolution

| Draft concern | Analysis | Final decision |
| --- | --- | --- |
| WebSocket delivery confused with durability | A frame can arrive before disk commit; an acknowledgement can be lost after commit. | Acknowledge only after SQLite commit. Replay is safe because Yjs updates are idempotent. |
| Failed persistence after mutating live state | Uncommitted text could leak into later reads or broadcasts. | Build a candidate from stored state; persist before broadcasting. |
| Reconnect delta misses deletion knowledge | State vectors alone are not a complete equality test for deletes. | Send full Yjs state on handshake. Incremental updates are used while connected. |
| Unsafe full-text replacement | It destroys concurrent-edit identity and can overwrite other edits. | Persist and exchange CRDT updates; CodeMirror edits Y.Text through its binding. |
| Presence lifecycle | Ghost cursors can survive an unclean disconnect. | Track per-socket client IDs, remove awareness on close, and heartbeat dead connections. |
| Public demo abuse | A share link is not authentication; anonymous creation can exhaust disk/memory. | Explicit public-data warning, bounded sizes, rate limits and connection/document caps. |
| Free App Service hosting | F1 has only five WebSockets, idle/CPU limits, and network-backed `/home`; SQLite wants reliable local filesystem semantics. | With the user's subsequent credit-backed spending approval, use a minimal Linux VM with local persistent storage. |
| Benchmark overclaim | Loopback latency is not internet latency or a scalability result. | Report parameters, method, percentiles and environment; no production-scale claims. |
| Offline scope ambiguity | In-memory edits survive a network outage, not tab closure. | State this in UI and docs; warn before unloading unsaved work. No offline startup promise. |

This is the single completed review pass. The findings above are incorporated
in the final design, task list, and acceptance checks.

## Saved-state contract

- **Connecting / synchronizing:** the initial or reconnect handshake is pending.
- **Pending:** local edits are not yet covered by a server persistence ACK.
- **Saved to server:** the current local sequence is covered by an ACK emitted
  after a SQLite commit. This does not claim all other users have stopped editing.
- **Offline / reconnecting:** typing remains available in an already-open tab.
- **Error:** rejected data or failed storage is displayed; it is not shown as saved.
- Saved means durable across process restart on the same functioning disk, not
  protection against disk loss, resource deletion, or missing backups.

## Deployment constraints and delivery gate

Use only the personally authorized subscription, with isolated Azure CLI
configuration. Prefer Central India, otherwise a region with minimal VM capacity.
Start with Standard_B1s (1 vCPU / 1 GiB), a small Standard SSD/LRS OS disk,
one public IP, one NIC/VNet and an NSG. Do not add a managed database, Redis,
container registry, paid monitoring, or autoscaling. No subscription identifiers,
credentials, private keys or deployment state belong in the public repository.

Use an Azure DNS label and Caddy/Let's Encrypt for browser-trusted HTTPS/WSS.
Restrict SSH to the operator's IP; expose only HTTP/HTTPS publicly. Run the app
as an unprivileged user, keep SQLite outside release directories, and restart
through systemd. VM and disk/IP charges may consume credits; deallocation does
not stop disk/IP charges. Document cleanup.

The demo is complete only after live HTTPS, two-client convergence, save/reopen,
and service-restart persistence checks pass. If account login, quota or regional
capacity blocks deployment, report the exact blocker rather than claiming success.

## Acceptance matrix

| Requirement | Evidence |
| --- | --- |
| Create/open/share | HTTP integration and browser flow |
| Two or more concurrent editors | Real WebSocket clients plus two browser contexts |
| Presence and remote cursor | Awareness lifecycle and rendered cursor assertions |
| Overlapping insert/delete convergence | Compare complete Y.Text results after synchronization |
| Offline concurrent merge | Offline/online edits, reconnect, equal text and retained insertions |
| Persistence/restart | New database connection and a restarted service reading acknowledged edits |
| Honest save state | Delayed ACK, offline state, rejected writes and reconnect tests |
| Benchmark | Checked-in measured report, rerunnable command and method |
| Public demo | HTTPS and live multi-client/restart smoke checks |

---

# Release 2: document usability

Status: completed and deployed on 2026-12-10 after one plan review. All approved
features and acceptance checks passed; deferred features remain out of scope.

## Current-feature review

The existing application already provides shared document creation, CodeMirror
plain-text editing, Yjs convergence, awareness/cursors, local keyboard undo,
temporary offline editing, automatic reconnection, persisted-save ACKs, SQLite
recovery, bounded requests, tests, benchmark and an HTTPS Azure demo.

Observed gaps: all documents display "Untitled draft"; reopening requires
remembering the link; there is no file import/download; Find/Replace and visible
Undo/Redo are absent; autosave is implemented but not sufficiently explained.
The existing save question is a discoverability issue, not evidence that
persistence is broken.

## Proposed and approved features

| Candidate | User value / learning value | Decision |
| --- | --- | --- |
| Shared titles | Recognizable documents; concurrent metadata modeling | Add |
| Searchable browser-local recents | Return to work without losing URLs; local-storage boundaries | Add |
| UTF-8 text import and download | Start from files and retain local copies; validation and atomicity | Add |
| Find/Replace and visible Undo/Redo | Practical editing; CRDT-aware transactions | Add |
| Clear autosave guidance | Distinguish database persistence from local files | Add |
| Authentication/private libraries | Changes the security and ownership model substantially | Defer |
| History, rich text, comments, offline reload recovery | Outside the approved focused release | Defer |

## Final implementation

1. Titles: store an atomic, trimmed, 1..120-character title as
   `Y.Map('metadata').get('title')`, synchronized and persisted with the text.
   Submit renames explicitly; do not merge title keystrokes as body text.
   Existing documents retain an "Untitled draft" display fallback without a
   database migration or writing that fallback into the CRDT on every open.
2. Recents: store up to 30 document IDs, titles and visit times in localStorage;
   home-page search and remove-from-recents, without deleting server content.
   Label this "Recent on this browser"; store no body text; refresh other tabs
   via storage events. Show storage failures and an explicit reset action.
3. Files: import a validated UTF-8 `.txt` into a new document; download current
   text with a safe title-based filename. Limit file bytes to 400,000, body to
   100,000 UTF-16 code units and CRDT state to 1 MiB. Strip a UTF-8 BOM, normalize
   CRLF/CR to LF, reject malformed UTF-8/NUL/binary content, and validate on both
   client and server. Persist initial title and body in one insert before
   returning the new link; never overwrite a shared document during import.
   Download the complete current Y.Text, including unsaved offline edits,
   without clearing pending status or suggesting those edits reached the server.
4. Tools: reuse CodeMirror search and Yjs undo; add accessible controls and
   explicit autosave/download help. One Y.UndoManager owns body undo for both
   keyboard and buttons. Remote edits, initial import and title renames must not
   be undone by the local body Undo button. Find/Replace uses editor transactions,
   not full-document replacement or DOM text scraping.
5. Verify the full existing/new test suite, benchmark, deployment compatibility
   and actual service restart. Deploy to the existing VM without new resources.

Commit each numbered implementation task separately, with planning and final
verification/deployment commits. Update this plan, the learning guide, README,
verification report and directly affected operations notes.

## Single review: findings, analysis and resolutions

| Draft concern | Analysis | Final resolution |
| --- | --- | --- |
| Titles modeled like body text | Concurrent whole-name edits could create surprising mixed names; old clients have no title. | Use an atomic Y.Map value; deterministic Yjs conflict winner, explicit submit, read-only fallback for legacy documents. |
| "My documents" sounds private | No authentication or ownership exists. A global listing exposes links. | Browser-local bookmarks only; never add a public list endpoint. Removal does not delete the document. |
| Storage disabled/corrupt | LocalStorage can throw or contain invalid data. Silent defaults hide failure. | Validate versioned data, show errors, offer explicit reset, keep the editor usable. |
| Import is create-then-edit | A disconnected browser could leave a blank document after reporting import success. | Validate and persist the initial state atomically on the server before HTTP 201. |
| File extensions and size are insufficient validation | A `.txt` can contain binary bytes or malformed UTF-8; CodeMirror normalizes line endings. | Fatal UTF-8 decoding, NUL/control rejection, explicit byte/text/state bounds and canonical LF. |
| Export viewed DOM text | Cursor labels and virtualized offscreen text would corrupt/truncate the file. | Export the underlying complete Y.Text snapshot, sanitize filename, revoke Blob URLs. |
| Browser Undo or second history stack | Could replace whole text or erase collaborators' changes. | Reuse the binding's Yjs UndoManager and editor transaction origins. |
| Manual Save button | Would imply autosave is absent or local download equals server persistence. | Keep ACK-based autosave; explain it beside status and separate Download .txt clearly. |
| Deployment affects current documents | Existing database and shared links must survive. | No schema migration; preserve data directory, back up before update, verify an old link and restart after deployment. |

This completes the one review pass for release 2; no additional feature scope
is being added during implementation.

## Release 2 acceptance checks

- Legacy documents open unchanged; titles synchronize between peers, survive
  reconnect/reopen/restart, and reject blank/oversized values without losing body text.
- Recents persist through home/reload, filter by title, remove only local
  bookmarks, update across tabs and fail visibly if storage is unavailable/corrupt.
- Valid Unicode/empty text files import; malformed, binary and oversized inputs
  are rejected without creating a document. Imported title/body are durable.
- Download bytes equal the full current text, including offline pending edits,
  even beyond the rendered viewport; filename cannot contain path separators.
- Find/Replace edits synchronize; Undo/Redo reverses only local body changes.
- Mobile and dark-theme controls remain accessible; autosave meaning is explicit.
- All original integration/browser tests, benchmark and CI pass; live browser
  checks, existing-link compatibility and service-restart persistence pass.

## Release 2 delivery

Planning, titles, recents, files, editing tools, regression fixes and deployment
were committed as separate tasks. Validation passed: strict build, 18 Node tests,
6 local browser tests, the same 6 tests against public HTTPS, and GitHub Actions.
An original document survived the update unchanged; a new document retained its
title and body after an actual service restart. The pre-update SQLite snapshot
passed an integrity check. No new Azure infrastructure was created.

See [verification evidence](VERIFICATION.md), [benchmark](BENCHMARK.md) and
[deployment operations](DEPLOYMENT.md). The [learning guide](LEARNING.md)
includes the approved feature design and related interview discussion.
