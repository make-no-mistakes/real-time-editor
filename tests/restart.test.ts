import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { decode, documentResponse } from '../src/shared/protocol.ts';
import { connect, waitFor } from './helpers.ts';
import { getDocumentTitle } from '../src/shared/document.ts';

test('acknowledged edits survive a killed process; open clients reconnect and merge', async () => {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve) => reservation.close(() => resolve()));
  const directory = mkdtempSync(join(tmpdir(), 'editor-restart-'));
  const url = `http://127.0.0.1:${address.port}`;
  const start = () => {
    const child = spawn(process.execPath, ['src/server/main.ts'], {
      env: { ...process.env, PORT: String(address.port), DATABASE_PATH: join(directory, 'test.sqlite') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (data: Buffer) => { output += data.toString(); });
    child.stderr.on('data', (data: Buffer) => { output += data.toString(); });
    return { child, ready: () => output.includes('editor_listening') };
  };
  const stop = async (child: ReturnType<typeof spawn>) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
  };
  let processState = start();
  let client: ReturnType<typeof connect> | undefined;
  try {
    await waitFor(processState.ready, 'Child server failed to start');
    const response = await fetch(`${url}/api/documents`, { method: 'POST' });
    const snapshot = documentResponse.parse(await response.json());
    client = connect(url, { id: snapshot.id, state: decode(snapshot.state) }, 'Restart tester');
    const active = client;
    await waitFor(() => active.status.phase === 'saved');
    active.text.insert(0, 'ACKNOWLEDGED');
    active.provider.doc.getMap('metadata').set('title', 'Saved restart title');
    await waitFor(() => active.status.phase === 'saved');
    await stop(processState.child);
    await waitFor(() => active.status.phase !== 'saved');
    active.text.insert(active.text.length, ' + OFFLINE');
    processState = start();
    await waitFor(processState.ready, 'Restarted server failed to start');
    const persisted = documentResponse.parse(await (await fetch(`${url}/api/documents/${snapshot.id}`)).json());
    const restored = new Y.Doc();
    Y.applyUpdate(restored, decode(persisted.state));
    assert.match(restored.getText('content').toString(), /^ACKNOWLEDGED/);
    assert.equal(getDocumentTitle(restored), 'Saved restart title');
    restored.destroy();
    await waitFor(() => active.status.phase === 'saved', 'Client did not reconnect after restart', 15_000);
    const final = documentResponse.parse(await (await fetch(`${url}/api/documents/${snapshot.id}`)).json());
    const result = new Y.Doc();
    Y.applyUpdate(result, decode(final.state));
    assert.equal(result.getText('content').toString(), 'ACKNOWLEDGED + OFFLINE');
    result.destroy();
  } finally {
    client?.provider.destroy();
    await stop(processState.child);
    rmSync(directory, { recursive: true });
  }
});
