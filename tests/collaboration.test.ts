import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { connect, startServer, waitFor } from './helpers.ts';
import { DEFAULT_TITLE, getDocumentTitle } from '../src/shared/document.ts';
import { decode, documentResponse } from '../src/shared/protocol.ts';

test('real clients converge after overlapping insert/delete and remove disconnected presence', async () => {
  const server = await startServer();
  const snapshot = server.store.create();
  const a = connect(server.url, snapshot, 'Alice');
  const b = connect(server.url, snapshot, 'Bob');
  try {
    await waitFor(() => a.status.phase === 'saved' && b.status.phase === 'saved');
    await waitFor(() => a.names.length === 2 && b.names.length === 2);
    a.text.insert(0, '0123456789');
    await waitFor(() => b.text.toString() === '0123456789');
    a.provider.doc.transact(() => { a.text.delete(2, 4); a.text.insert(2, 'ALPHA'); });
    b.provider.doc.transact(() => { b.text.delete(1, 4); b.text.insert(1, 'BETA'); });
    await waitFor(() => a.status.phase === 'saved' && b.status.phase === 'saved' &&
      a.text.toString() === b.text.toString(), 'Concurrent edits did not converge');
    assert.match(a.text.toString(), /ALPHA/);
    assert.match(a.text.toString(), /BETA/);
    const persisted = new Y.Doc();
    Y.applyUpdate(persisted, server.store.get(snapshot.id).state);
    assert.equal(persisted.getText('content').toString(), a.text.toString());
    persisted.destroy();
    b.provider.destroy();
    await waitFor(() => a.names.length === 1, 'Disconnected collaborator remained visible');
  } finally {
    a.provider.destroy();
    b.provider.destroy();
    await server.close();
  }
});

test('a failed database write is not acknowledged, broadcast or stored', async () => {
  const server = await startServer();
  const snapshot = server.store.create();
  const a = connect(server.url, snapshot, 'Alice');
  const b = connect(server.url, snapshot, 'Bob');
  try {
    await waitFor(() => a.status.phase === 'saved' && b.status.phase === 'saved');
    server.store.merge = () => { throw new Error('Injected disk failure'); };
    a.text.insert(0, 'NOT SAVED');
    await waitFor(() => a.status.phase === 'error');
    assert.equal(a.status.pending, 1);
    assert.equal(b.text.toString(), '');
    assert.deepEqual(server.store.get(snapshot.id).state, snapshot.state);
  } finally {
    a.provider.destroy();
    b.provider.destroy();
    await server.close();
  }
});

test('HTTP creates and opens documents and rejects invalid identifiers', async () => {
  const server = await startServer();
  try {
    const created = await fetch(`${server.url}/api/documents`, { method: 'POST' });
    assert.equal(created.status, 201);
    const body = await created.json();
    const opened = await fetch(`${server.url}/api/documents/${body.id}`);
    assert.equal(opened.status, 200);
    assert.deepEqual(await opened.json(), body);
    assert.equal((await fetch(`${server.url}/api/documents/not-an-id`)).status, 400);
    assert.equal((await fetch(`${server.url}/api/documents/00000000-0000-4000-8000-000000000001`)).status, 404);
  } finally {
    await server.close();
  }
});

test('disconnected and online edits including deletes merge after reconnection', async () => {
  const server = await startServer();
  const snapshot = server.store.create();
  const a = connect(server.url, snapshot, 'Alice');
  const b = connect(server.url, snapshot, 'Bob');
  try {
    await waitFor(() => a.status.phase === 'saved' && b.status.phase === 'saved');
    a.text.insert(0, '0123456789');
    await waitFor(() => a.status.phase === 'saved' && b.text.length === 10);
    a.provider.setOnline(false);
    assert.equal(a.status.phase, 'offline');
    a.provider.doc.transact(() => { a.text.delete(2, 3); a.text.insert(2, 'OFFLINE'); });
    b.provider.doc.transact(() => { b.text.delete(3, 3); b.text.insert(3, 'ONLINE'); });
    assert.equal(a.status.pending, 1);
    await waitFor(() => b.status.phase === 'saved');
    a.provider.setOnline(true);
    await waitFor(() => a.status.phase === 'saved' && a.text.toString() === b.text.toString());
    await waitFor(() => a.names.length === 2 && b.names.length === 2, 'Presence did not return after reconnect');
    assert.match(a.text.toString(), /OFFLINE/);
    assert.match(a.text.toString(), /ONLINE/);
    assert.equal(a.status.pending, 0);
    assert.doesNotMatch(a.text.toString(), /[2345]/);
  } finally {
    a.provider.destroy(); b.provider.destroy();
    await server.close();
  }
});

test('legacy documents and concurrent offline title renames preserve body and converge', async () => {
  const server = await startServer();
  const snapshot = server.store.create();
  const a = connect(server.url, snapshot, 'Alice');
  const b = connect(server.url, snapshot, 'Bob');
  try {
    await waitFor(() => a.status.phase === 'saved' && b.status.phase === 'saved');
    assert.equal(getDocumentTitle(a.provider.doc), DEFAULT_TITLE);
    assert.equal(a.provider.doc.getMap('metadata').has('title'), false);
    a.text.insert(0, 'Body stays intact');
    await waitFor(() => b.text.toString() === a.text.toString() && a.status.phase === 'saved');
    a.provider.setOnline(false);
    a.provider.doc.getMap('metadata').set('title', 'Offline title');
    b.provider.doc.getMap('metadata').set('title', 'Online title');
    await waitFor(() => b.status.phase === 'saved');
    a.provider.setOnline(true);
    await waitFor(() => a.status.phase === 'saved' &&
      getDocumentTitle(a.provider.doc) === getDocumentTitle(b.provider.doc));
    assert.ok(['Offline title', 'Online title'].includes(getDocumentTitle(a.provider.doc)));
    assert.equal(a.text.toString(), 'Body stays intact');
    assert.equal(b.text.toString(), 'Body stays intact');
    const stored = new Y.Doc();
    Y.applyUpdate(stored, server.store.get(snapshot.id).state);
    assert.equal(getDocumentTitle(stored), getDocumentTitle(a.provider.doc));
    stored.destroy();
  } finally {
    a.provider.destroy(); b.provider.destroy();
    await server.close();
  }
});

test('HTTP import validates at the boundary and returns already-persisted title and text', async () => {
  const server = await startServer();
  const doc = new Y.Doc();
  try {
    const wrongType = await fetch(`${server.url}/api/documents`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'not a JSON import',
    });
    assert.equal(wrongType.status, 415);
    const malformed = await fetch(`${server.url}/api/documents`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken',
    });
    assert.equal(malformed.status, 400);
    const oversized = await fetch(`${server.url}/api/documents`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'x'.repeat(1_600_000) }),
    });
    assert.equal(oversized.status, 413);
    const create = (body: unknown) => fetch(`${server.url}/api/documents`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    for (const body of [{ text: 'a\u0000b' }, { title: '' }, { text: 'x'.repeat(100_001) }, { other: true }]) {
      assert.equal((await create(body)).status, 400);
    }
    const response = await create({ title: 'Imported', text: 'Hello\r\nWorld \u{1f642}' });
    assert.equal(response.status, 201);
    const snapshot = documentResponse.parse(await response.json());
    Y.applyUpdate(doc, decode(snapshot.state));
    assert.equal(getDocumentTitle(doc), 'Imported');
    assert.equal(doc.getText('content').toString(), 'Hello\nWorld \u{1f642}');
    const reopened = documentResponse.parse(await (await fetch(`${server.url}/api/documents/${snapshot.id}`)).json());
    assert.equal(reopened.state, snapshot.state);
  } finally {
    doc.destroy(); await server.close();
  }
});
