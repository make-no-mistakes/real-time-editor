import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server/app.ts';

const directory = mkdtempSync(join(tmpdir(), 'editor-browser-'));
const app = createApp({ database: join(directory, 'test.sqlite') });
app.server.listen(4173, '127.0.0.1');
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void app.close().then(() => rmSync(directory, { recursive: true }), (error: unknown) => {
      console.error('test_server_cleanup_failed', error);
      process.exitCode = 1;
    });
  });
}
