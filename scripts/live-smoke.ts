import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { decode, documentId, documentResponse } from '../src/shared/protocol.ts';
import { connect, waitFor } from '../tests/helpers.ts';

const baseUrl = process.argv[2];
if (!baseUrl || !/^https?:\/\//.test(baseUrl)) throw new Error('Usage: node scripts/live-smoke.ts <url> [document-id]');
const expected = 'Saved before restart. Non-sensitive verification sample.';
let id = process.argv[3];
if (!id) {
  const response = await fetch(`${baseUrl}/api/documents`, { method: 'POST' });
  if (!response.ok) throw new Error(`Create failed: HTTP ${response.status}`);
  const snapshot = documentResponse.parse(await response.json());
  id = snapshot.id;
  const client = connect(baseUrl, { id, state: decode(snapshot.state) }, 'Persistence check');
  try {
    await waitFor(() => client.status.phase === 'saved', 'Initial sync failed', 15_000);
    client.text.insert(0, expected);
    await waitFor(() => client.status.phase === 'saved', 'Save ACK not received', 15_000);
  } finally {
    client.provider.destroy();
  }
}
documentId.parse(id);
const response = await fetch(`${baseUrl}/api/documents/${id}`);
if (!response.ok) throw new Error(`Open failed: HTTP ${response.status}`);
const snapshot = documentResponse.parse(await response.json());
const restored = new Y.Doc();
try {
  Y.applyUpdate(restored, decode(snapshot.state));
  assert.equal(restored.getText('content').toString(), expected);
  console.log(JSON.stringify({ documentId: id, persistedTextMatches: true, checkedAt: new Date().toISOString() }));
} finally {
  restored.destroy();
}
