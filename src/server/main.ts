import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const app = createApp({ database: process.env.DATABASE_PATH ?? 'data/editor.sqlite' });
app.server.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log(`editor_listening port=${port}`);
});
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void app.close().catch((error: unknown) => {
      console.error('shutdown_failed', error);
      process.exitCode = 1;
    });
  });
}
