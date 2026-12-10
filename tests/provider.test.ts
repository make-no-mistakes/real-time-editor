import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { clientMessage, encode } from '../src/shared/protocol.ts';
import { connect, waitFor } from './helpers.ts';

test('a delayed ACK cannot mark newer edits saved', async () => {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((resolve) => wss.once('listening', resolve));
  const address = wss.address();
  assert.ok(address && typeof address !== 'string');
  const doc = new Y.Doc();
  const state = Y.encodeStateAsUpdate(doc);
  const received: number[] = [];
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'sync', state: encode(state) }));
    ws.on('message', (raw) => {
      const message = clientMessage.parse(JSON.parse(raw.toString()));
      if (message.type === 'update') received.push(message.seq);
    });
  });
  const client = connect(`http://127.0.0.1:${address.port}`,
    { id: '00000000-0000-4000-8000-000000000001', state }, 'Test');
  try {
    await waitFor(() => received.includes(0));
    assert.equal(client.status.phase, 'syncing');
    const ws = [...wss.clients][0]!;
    ws.send(JSON.stringify({ type: 'ack', seq: 0 }));
    await waitFor(() => client.status.phase === 'saved');
    client.text.insert(0, 'A');
    client.text.insert(1, 'B');
    await waitFor(() => received.includes(2));
    ws.send(JSON.stringify({ type: 'ack', seq: 1 }));
    await waitFor(() => client.status.pending === 1);
    assert.equal(client.status.phase, 'pending');
    ws.send(JSON.stringify({ type: 'ack', seq: 2 }));
    await waitFor(() => client.status.phase === 'saved');
  } finally {
    client.provider.destroy();
    doc.destroy();
    for (const ws of wss.clients) ws.terminate();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});
