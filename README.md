# Shared Draft

A plain-text collaborative editor built for learning and a resume demonstration.
Only non-sensitive sample content belongs here: anyone with a document link can edit.

- [Final plan and review](PLAN.md)
- [Learning guide and interview questions](LEARNING.md)
- [Original requirements](info.md)

## Local development

Requires Node.js 24 LTS (24.18+). No external database is needed.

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
