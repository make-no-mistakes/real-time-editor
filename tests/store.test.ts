import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { DocumentStore } from '../src/server/store.ts';
import { MAX_TEXT_LENGTH } from '../src/shared/protocol.ts';
import { getDocumentTitle } from '../src/shared/document.ts';

test('CRDT state survives a database close/reopen and merges duplicate updates', () => {
  const directory = mkdtempSync(join(tmpdir(), 'editor-store-'));
  const path = join(directory, 'test.sqlite');
  let store = new DocumentStore(path);
  const doc = new Y.Doc();
  const reopened = new Y.Doc();
  try {
    const { id } = store.create();
    doc.getText('content').insert(0, 'Persisted sample');
    doc.getMap('metadata').set('title', 'Persistent title');
    const update = Y.encodeStateAsUpdate(doc);
    store.merge(id, update);
    store.close();
    store = new DocumentStore(path);
    store.merge(id, update);
    Y.applyUpdate(reopened, store.get(id).state);
    assert.equal(reopened.getText('content').toString(), 'Persisted sample');
    assert.equal(getDocumentTitle(reopened), 'Persistent title');
  } finally {
    store.close();
    doc.destroy();
    reopened.destroy();
    rmSync(directory, { recursive: true });
  }
});

test('invalid titles are rejected without changing stored body or metadata', () => {
  const store = new DocumentStore(':memory:');
  const doc = new Y.Doc();
  try {
    const { id } = store.create();
    doc.getText('content').insert(0, 'Accepted content');
    const accepted = store.merge(id, Y.encodeStateAsUpdate(doc));
    for (const title of ['', ' ', 'x'.repeat(121), 'bad\nname', 42]) {
      doc.getMap('metadata').set('title', title);
      assert.throws(() => store.merge(id, Y.encodeStateAsUpdate(doc)), /Invalid CRDT update or document title/);
      assert.deepEqual(store.get(id).state, accepted.state);
    }
  } finally {
    doc.destroy(); store.close();
  }
});

test('initial imported title and text persist together and invalid imports consume no document slots', () => {
  const store = new DocumentStore(':memory:');
  const doc = new Y.Doc();
  try {
    for (let i = 0; i < 101; i++) {
      assert.throws(() => store.create({ title: 'Invalid', text: '\u0000' }), /binary\/control/);
    }
    const snapshot = store.create({ title: 'Imported notes', text: 'First\r\nSecond \u4e16\u754c' });
    Y.applyUpdate(doc, store.get(snapshot.id).state);
    assert.equal(doc.getText('content').toString(), 'First\nSecond \u4e16\u754c');
    assert.equal(getDocumentTitle(doc), 'Imported notes');
    assert.throws(() => store.create({ text: '\uD800' }), /invalid Unicode/);
  } finally {
    doc.destroy(); store.close();
  }
});

test('invalid and oversized edits never replace accepted state', () => {
  const store = new DocumentStore(':memory:');
  const doc = new Y.Doc();
  try {
    const { id, state } = store.create();
    assert.throws(() => store.merge(id, new Uint8Array([255])), /Invalid CRDT/);
    doc.getText('content').insert(0, 'x'.repeat(MAX_TEXT_LENGTH + 1));
    assert.throws(() => store.merge(id, Y.encodeStateAsUpdate(doc)), /Document limit/);
    assert.deepEqual(store.get(id).state, state);
  } finally {
    doc.destroy();
    store.close();
  }
});
