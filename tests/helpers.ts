import { setTimeout } from 'node:timers/promises';
import { createApp } from '../src/server/app.ts';
import { CollaborationProvider } from '../src/client/provider.ts';
import type { SyncStatus } from '../src/client/provider.ts';
import { encode } from '../src/shared/protocol.ts';

export async function waitFor(predicate: () => boolean, message = 'Condition not met', timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(message);
    await setTimeout(10);
  }
}

export async function startServer(database = ':memory:') {
  const app = createApp({ database });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('Missing TCP address');
  return { ...app, url: `http://127.0.0.1:${address.port}` };
}

export function connect(url: string, snapshot: { id: string; state: Uint8Array }, name: string) {
  let status: SyncStatus = { phase: 'connecting', pending: 0, error: '' };
  let names: string[] = [];
  const provider = new CollaborationProvider({
    id: snapshot.id, initialState: encode(snapshot.state), name, baseUrl: url,
    onStatus: (value) => { status = value; }, onPresence: (value) => { names = value; },
  });
  return { provider, text: provider.doc.getText('content'), get status() { return status; }, get names() { return names; } };
}
