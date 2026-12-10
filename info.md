# Real-Time Collaborative Editor

## Goal

Build a usable plain-text editor in which multiple people can edit the same
document concurrently, temporarily disconnect, and reconnect without losing
accepted edits or leaving clients with different document contents.

## Resume Value

Demonstrate frontend/backend integration, real-time communication, concurrent
state synchronization, persistence, failure handling, and product delivery.

## MVP Scope

- Create a document and open it through a shareable link.
- Support two or more simultaneous editors.
- Show collaborator presence and remote cursor positions.
- Synchronize concurrent text edits using an established CRDT or operational
  transformation library.
- Persist document state and restore it after clients close or the service
  restarts.
- Allow an already-open document to accept edits during a temporary connection
  loss and merge those edits after reconnection.
- Show connection and synchronization status so pending changes are visible.
- Provide a deployed demonstration using non-sensitive sample content.

Document what "saved" means and distinguish local pending changes from
server-persisted changes. A shareable link in the MVP is not a claim of private
document access control.

## Out of Scope for the MVP

- Rich-text formatting, embedded media, and a Notion-style block system.
- Comments, mentions, organizations, billing, and granular permissions.
- Full offline application startup or cross-device offline storage.
- User-facing version history and restoration.
- Implementing a new collaboration algorithm from scratch.
- Multi-region deployment or internet-scale performance claims.

## Milestones

1. Build a single-user editor with document creation and persistent storage.
2. Add simultaneous editing and collaborator presence.
3. Handle disconnections, reconnection, and pending-edit synchronization.
4. Automate concurrency and persistence checks, then deploy the demo.

## Verification and Completion Criteria

- Two browser clients can concurrently insert and delete overlapping text.
- After edits stop and synchronization completes, all connected clients have
  identical document contents.
- A disconnected client and an online client can both edit, then reconnect and
  converge without silently dropping their edits.
- Reopening the document reproduces its server-persisted state.
- Restarting the service preserves edits that were acknowledged as saved.
- Automated multi-client tests cover concurrent edits and reconnection.
- A reproducible benchmark reports client count, document size, edit rate, and
  synchronization latency, with the measurement method explained.
- The demo and design notes explain what the collaboration library provides
  and what the application implements.

## Optional Extensions

- Version history and restore.
- Authenticated private documents.
- Rich-text editing.
- Load testing and improvements based on measured bottlenecks.
