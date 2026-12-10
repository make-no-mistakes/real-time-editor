# Learning guide: real-time collaborative editor

## High-level learning path

1. Follow a keystroke from CodeMirror to Y.Text, a Yjs binary update, the
   WebSocket server, a SQLite commit, a peer, and a persistence acknowledgement.
2. Understand identity: document UUID, Yjs client ID, CRDT item IDs, awareness
   client ID, and local acknowledgement sequence are different concepts.
3. Open two browser profiles. Edit the same position, delete overlapping
   ranges, disconnect one profile, edit both, then reconnect.
4. Inspect the protocol and tests. Introduce a storage failure and check that
   the UI does not claim the edit is saved.
5. Run the benchmark and explain what the numbers do and do not establish.
6. Deploy one instance, restart it, and verify acknowledged content remains.
7. Model shared titles separately from body text, then compare shared metadata
   with browser-only recent-document bookmarks.
8. Trace a text-file import from decoding/validation to one database insert;
   contrast a local download with a server save ACK.
9. Run Find/Replace and undo your edits while another collaborator is typing.

## Architecture in words

Browser A and browser B each hold a Y.Doc containing a body Y.Text and a
metadata Y.Map for the title. CodeMirror's
Yjs binding translates editor transactions into CRDT operations and translates
remote operations back into editor transactions. A WebSocket connection carries
updates and ephemeral awareness. The server persists binary Yjs state in SQLite
before acknowledging writes or relaying them. HTTP creates and opens documents.
The same backend serves the compiled UI. Caddy terminates HTTPS/WSS in deployment.

**Library responsibilities:** Yjs conflict resolution, update encoding/merging,
relative positions, and sequence identity; y-protocols awareness clocks/timeouts;
y-codemirror.next editor synchronization, remote cursors, and selective undo.

**Application responsibilities:** document URLs, transport protocol, reconnect,
save acknowledgements, storage, validation, limits, UI/status/error handling,
deployment, observability, testing and reproducible measurements.

## CRDT discussion points

- A Conflict-free Replicated Data Type allows replicas to accept local operations
  and merge them without a central transformation step. Convergence requires
  eventual delivery of valid updates; it is not an unconditional network guarantee.
- Yjs uses a sequence CRDT with uniquely identified items and deterministic
  ordering. Item identity includes a client ID and a logical clock. It does not
  resolve conflicts by trusting wall-clock timestamps.
- Binary updates are commutative, associative and idempotent: delivery order and
  duplicate delivery do not change the converged state. An edit's causal
  dependencies can be buffered until they arrive.
- Insertion positions are not stable numeric offsets. Relative positions anchor
  a cursor to CRDT content so concurrent insertions do not simply displace an
  unrelated absolute offset.
- Deletes carry deletion information. Equal state vectors are not sufficient
  proof of equal visible text. Compare actual content in convergence tests.
- Tombstones/structural metadata let replicas interpret old operations.
  Garbage collection and offline-history retention have tradeoffs. This project
  relies on Yjs behavior, not a bespoke compaction algorithm.
- A CRDT guarantees convergence, not necessarily every user's intended wording.
  Concurrent deletion and insertion can produce a valid but surprising result.
- CRDT storage must preserve identity and deletion metadata. Saving just a string
  and recreating a Y.Doc loses the information required to reconcile old replicas.
- A central persistence server does not make the algorithm OT. Network topology,
  storage authority and conflict-resolution strategy are distinct choices.

## Common interview questions and concise answers

### Product and architecture

**1. What did you build, and why?**  
A shareable plain-text editor for simultaneous editing and temporary network
loss. It demonstrates browser/backend integration, distributed state,
durability and failure recovery without hiding them behind rich-text features.

**2. Why TypeScript on both sides?**  
The browser/editor/Yjs ecosystem is native to JavaScript. TypeScript shares
protocol types and improves refactoring. Runtime validation is still required
because network data is untrusted and types disappear at runtime.

**3. Why WebSockets instead of polling or SSE?**  
Editing and presence need low-latency bidirectional messages. SSE is one-way
and needs a separate write channel. Polling adds repeated requests and delay.
WebSockets still need heartbeat, reconnect, flow limits and application ACKs.

**4. Why SQLite rather than PostgreSQL or Redis?**  
One small backend and small documents do not require a separate database
service. SQLite provides transactional commits on a local persistent disk.
Redis alone would not satisfy this durability contract by default. A multi-node
service would require a redesigned shared persistence and fan-out layer.

**5. Why plain text?**  
It exposes synchronization fundamentals while limiting schema, rendering and
editor complexity. Rich text and authorization are deliberately outside the MVP.

### Distributed systems and algorithm

**6. CRDT versus operational transformation?**  
OT transforms operations against concurrent operations, often using an ordered
server revision history. CRDTs encode stable identities and deterministic merge
rules. Both can work; Yjs supplies a mature offline-friendly CRDT and bindings.

**7. What happens when two users insert at the same offset?**  
Each generates distinct item IDs. The sequence CRDT deterministically orders
the items so replicas agree after exchange, regardless of message arrival order.
The application does not implement its own tie-breaker.

**8. How do you handle overlapping deletes?**  
Deletion targets CRDT items rather than repeatedly deleting raw numeric ranges
on the server. Duplicate/overlapping deletions merge. Tests compare final text
without assuming a human-intent ordering for every concurrent operation.

**9. How are edits merged after offline work?**  
The open tab retains its Y.Doc. Reconnect receives persisted server state and
submits its merged full state. The server commits and acknowledges; subsequent
messages return to incremental updates. Updates include deletion metadata.

**10. Do you guarantee exactly-once delivery?**  
No. An ACK can be lost after a successful commit. Reconnect/replay provides
at-least-once application attempts, and Yjs idempotence makes duplicates safe.
There is no claim of exactly-once network delivery.

**11. What is a state vector?**  
A compact record of known logical clocks per Yjs client, useful for generating
missing updates. It is not a content hash and does not by itself capture all
delete knowledge. The MVP uses full-state reconnect for simplicity.

**12. Does this provide strong consistency?**  
Connected users can briefly see different states; offline users certainly can.
Replicas converge after exchanging updates. A save ACK certifies a particular
local sequence has reached the durable server, not global edit quiescence.

**13. Can users work offline forever?**  
The MVP supports temporary network loss in an already-open tab. It does not
promise offline startup, durable browser storage or survival of an offline reload.

### Durability and reliability

**14. What exactly does Saved mean?**  
The server has committed Yjs state covering the client's acknowledged sequence
to SQLite. It survives service restart on the same intact disk. It is not a
backup guarantee and does not protect against deletion of the Azure disk.

**15. What if the server crashes just before or after an ACK?**  
Before commit, no ACK is sent and the client retains pending edits. After commit
but before ACK delivery, replay is safe. After ACK delivery, reopening reads the
committed state. Crash/power loss guarantees also depend on storage semantics.

**16. Why persist before broadcasting?**  
Broadcast-before-commit could expose edits as accepted even when storage fails.
The server builds a candidate and commits it before telling clients it succeeded.

**17. How do you avoid an old ACK clearing newer pending changes?**  
Monotonic client-local sequence numbers. ACK N covers edits through N, not edits
N+1 onward. Only the current connection's messages affect its handshake state.

**18. Why not persist each user's full text?**  
Last-writer-wins replacement overwrites concurrent edits. The server merges
binary CRDT state and keeps CRDT metadata, rather than choosing a winning string.

**19. How do dead connections and ghost cursors disappear?**  
WebSocket ping/pong detects dead sockets. On close the server removes owned
awareness state. Awareness also has clocks and stale-state expiry.

**20. How does undo work with collaborators?**  
Yjs-aware undo tracks local editing transactions, rather than restoring an old
whole-document string and erasing remote contributions.

### Boundaries, testing and operations

**21. Is the share link private or authenticated?**  
No. Anyone with the URL can edit. Random IDs reduce accidental discovery but
are not identity-based authorization. The demo must contain only sample content.

**22. How do you prevent a public demo from exhausting resources?**  
Validate message shapes and IDs, bound frame/document size and document count,
limit clients and write/create rates, and reject failures visibly. These are
basic controls, not a claim of comprehensive internet abuse resistance.

**23. What do your tests prove?**  
Concrete multi-client insertion/deletion convergence, offline merge, presence,
ACK behavior, reopen and restart persistence. They do not prove all possible
distributed executions; Yjs provides the algorithm, and tests validate integration.

**24. How do you measure synchronization latency?**  
Time a known local insertion until all participating replicas observe that
marker. Separately measure persistence ACK latency. Report counts, payload size,
edit rate, percentiles and environment. Loopback figures exclude internet delay.

**25. What is the first scaling bottleneck?**  
Full-state encoding/persistence per update, synchronous disk commits, one Node
event loop, per-room fan-out and retained CRDT metadata. Measure first. Do not
claim the local benchmark proves internet-scale capacity.

**26. How would multiple servers change the design?**  
They need shared durable state/update ordering and cross-node room fan-out.
Sticky sessions alone do not solve persistence or failover. SQLite on shared
network storage is not the answer. This is discussion, not MVP implementation.

**27. Why a VM for a small demo?**  
A small credit-backed VM gives SQLite a local persistent disk, supports long-lived
WebSockets, and permits HTTPS through Caddy. Tradeoff: OS maintenance, patching,
backups and instance availability remain the operator's responsibility.

**28. What would you improve next if requirements changed?**  
Discuss auth, browser persistence, backups, history or horizontal scaling as
tradeoffs only. None is claimed or implemented as an optional MVP feature.

## Demo and resume discussion

Suggested demo: create a document, share into another browser profile, type in
both, show remote cursors, disconnect one profile, type in both, reconnect,
show convergence and Saved, reopen, then demonstrate restart persistence.

Resume template (replace brackets only with actual measured results):

> Built a TypeScript collaborative editor using Yjs, WebSockets and SQLite;
> implemented durable save acknowledgements and offline-reconnect merging;
> verified concurrent edits and restart recovery with automated multi-client
> tests; measured [p95] convergence latency for [clients] at [edits/second].

Do not claim production traffic, private access, zero data loss under every
failure, or metrics from an unexecuted benchmark.

## Release 2: document usability and interview discussion

The implemented second release adds shared titles, searchable browser-local recents,
UTF-8 `.txt` import/download, Find/Replace, visible Undo/Redo, and clearer
autosave guidance. It does not add accounts, a public document directory,
server deletion, rich text, history, or durable offline tab-reload recovery.

### High-level implementation path

1. Keep body edits in Y.Text; add atomic title values in Y.Map metadata.
2. Derive a fallback for old documents rather than rewriting their stored state.
3. Keep recent links in a bounded, versioned localStorage structure. Treat it
   as a best-effort convenience, not an account library or authoritative database.
4. Validate an entire import before creating one durable initial document.
5. Download a snapshot of the Y.Text, not the editor DOM or the last saved copy.
6. Route replace/undo/redo through CodeMirror and Yjs transaction history.
7. Validate both the new features and the original distributed-system guarantees.

Extend the demo by renaming a shared document, returning through browser-local
recents, importing a UTF-8 file, replacing text and undoing only local edits.
Download pending offline text and explain why this does not change the server
save status. Show the difference between a browser bookmark, a text snapshot
and the complete persisted CRDT.

Updates now take an online SQLite snapshot before switching application code.
This is an update-recovery precaution, not a backup service: it lives on the same
VM disk, has no automatic retention policy, and cannot protect against disk loss.
Review snapshot retention and off-machine recovery separately if requirements grow.

**29. Why use Y.Map for titles but Y.Text for the body?**  
Body text benefits from character/item-level merging. A rename is a whole-value
decision: atomic map assignment avoids mixing fragments of concurrent names.
Yjs deterministically chooses a winner for concurrent assignments; this is not
a promise that the user's wall-clock-latest name always wins.

**30. How can an existing document gain metadata without a SQL migration?**  
SQLite stores the complete binary Y.Doc, so a new shared map fits within the
existing BLOB. An absent title displays a fallback. Do not initialize a default
on every replica: a late default write could compete with a real rename.

**31. Are recent documents an authenticated library?**  
No. They are bookmarks in the current browser profile: ID, cached title and visit
time only. Clearing browser data loses them, another device does not see them,
and any person using the same profile may see them. Removing a recent entry does
not delete server data. No global document-list API is introduced.

**32. What can go wrong with localStorage?**  
Quota, denied access, corrupt data and concurrent tab writes. Validate stored
data, report errors, provide an explicit reset, and refresh via storage events.
Read/modify/write is not a cross-tab transaction, so recents are best-effort;
document content and durability must never depend on this list.

**33. Why import into a new document rather than replace the open one?**  
Replacing a shared body could erase another person's ongoing work. A separate
document avoids that ambiguity. Persist title and body together before returning
success so a broken connection cannot leave a supposedly imported empty draft.

**34. Why validate beyond the `.txt` extension?**  
Extensions and MIME types are only hints. Decode UTF-8 in fatal mode, reject
binary controls, and bound bytes, text length and final CRDT state. Strip a BOM
and normalize CRLF/CR to LF because editor positions must refer to the same
canonical text on every replica. Repeat server-side validation.

**35. Is downloading the same as saving?**  
No. Download creates a local plain-text snapshot, including pending offline
edits. Saved to server requires a durable ACK. Download does not clear pending
edits and does not include Yjs identity/history/metadata; importing it creates
a new document, not a restored replica of the old one.

**36. Why not download `innerText` from the editor?**  
Editor DOM may contain remote-cursor names and only the visible viewport.
Export the complete Y.Text instead, use a sanitized filename, and revoke the
temporary Blob URL. Test file bytes, not just whether a download started.

**37. How do Find/Replace and Undo preserve collaboration?**  
CodeMirror replacements create normal editor transactions, which the Yjs
binding translates into CRDT operations. A single Y.UndoManager tracks local
body-edit origins for keyboard and buttons. It excludes remote updates,
initial imported content and title renames; undo is not whole-document rollback.

**38. What does validation of this release need beyond happy-path UI tests?**  
Concurrent/offline titles, old-document compatibility, storage denial/corruption,
malformed/oversized imports, export of unsaved/offscreen text, selective undo
with remote edits, mobile layout, and restart persistence. The original ACK,
offline-merge and process-crash tests remain regression gates.

## References

- [Yjs documentation](https://docs.yjs.dev/)
- [Yjs document updates](https://docs.yjs.dev/api/document-updates)
- [Yjs awareness](https://docs.yjs.dev/api/about-awareness)
- [Yjs relative positions](https://docs.yjs.dev/api/relative-positions)
- [CodeMirror reference](https://codemirror.net/docs/ref/)
- [SQLite atomic commit](https://www.sqlite.org/atomiccommit.html)
- [SQLite network filesystem caveats](https://www.sqlite.org/useovernet.html)
- [Node.js SQLite](https://nodejs.org/api/sqlite.html)
