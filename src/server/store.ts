import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { MAX_STATE_BYTES, MAX_TEXT_LENGTH } from '../shared/protocol.ts';
import { createDocumentSchema, getDocumentTitle } from '../shared/document.ts';
import type { NewDocument } from '../shared/document.ts';

export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Snapshot {
  id: string;
  state: Uint8Array;
  updatedAt: number;
}

export class DocumentStore {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode=DELETE;
      PRAGMA synchronous=FULL;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        state BLOB NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  create(initial: NewDocument = {}): Snapshot {
    const parsed = createDocumentSchema.safeParse(initial);
    if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? 'Invalid initial document.');
    const count = this.db.prepare('SELECT count(*) AS total FROM documents').get();
    if (Number(count?.total) >= 100) throw new AppError(507, 'Demo document limit reached.');
    const doc = new Y.Doc();
    try {
      if (parsed.data.title !== undefined) doc.getMap('metadata').set('title', parsed.data.title);
      if (parsed.data.text) doc.getText('content').insert(0, parsed.data.text);
      const state = Y.encodeStateAsUpdate(doc);
      if (state.length > MAX_STATE_BYTES) throw new AppError(413, 'Initial document is too large.');
      const snapshot = { id: randomUUID(), state, updatedAt: Date.now() };
      this.db.prepare('INSERT INTO documents VALUES (?, ?, ?)')
        .run(snapshot.id, snapshot.state, snapshot.updatedAt);
      return snapshot;
    } finally {
      doc.destroy();
    }
  }

  get(id: string): Snapshot {
    const row = this.db.prepare('SELECT state, updated_at FROM documents WHERE id = ?').get(id);
    if (!row) throw new AppError(404, 'Document not found. Check the shared link.');
    if (!(row.state instanceof Uint8Array) || typeof row.updated_at !== 'number') {
      throw new Error('Invalid stored document');
    }
    return { id, state: row.state, updatedAt: row.updated_at };
  }

  merge(id: string, update: Uint8Array): Snapshot {
    if (update.length > MAX_STATE_BYTES) throw new AppError(413, 'Document update is too large.');
    const snapshot = this.get(id);
    const candidate = new Y.Doc();
    try {
      Y.applyUpdate(candidate, snapshot.state);
      try {
        Y.applyUpdate(candidate, update);
        getDocumentTitle(candidate);
      } catch {
        throw new AppError(400, 'Invalid CRDT update or document title (1-120 characters).');
      }
      const state = Y.encodeStateAsUpdate(candidate);
      if (state.length > MAX_STATE_BYTES || candidate.getText('content').length > MAX_TEXT_LENGTH) {
        throw new AppError(413, 'Document limit reached (100,000 characters or 1 MiB CRDT state).');
      }
      const updatedAt = Date.now();
      this.db.prepare('UPDATE documents SET state = ?, updated_at = ? WHERE id = ?')
        .run(state, updatedAt, id);
      return { id, state, updatedAt };
    } finally {
      candidate.destroy();
    }
  }

  close(): void {
    this.db.close();
  }
}
