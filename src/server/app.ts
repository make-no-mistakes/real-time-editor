import { createServer } from 'node:http';
import { resolve } from 'node:path';
import express from 'express';
import type { ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { documentId, encode } from '../shared/protocol.ts';
import { AppError, DocumentStore } from './store.ts';
import { attachCollaboration } from './collaboration.ts';
import { createDocumentSchema } from '../shared/document.ts';

export function createApp(options: { database: string; staticDir?: string }) {
  const store = new DocumentStore(options.database);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        'connect-src': ["'self'", 'ws:', 'wss:'],
        'upgrade-insecure-requests': null,
      },
    },
    strictTransportSecurity: process.env.NODE_ENV === 'production',
  }));
  app.use(express.json({ limit: '1500kb' }));
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  let created = 0;
  let windowStart = Date.now();
  app.post('/api/documents', (req, res) => {
    const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
    if (hasBody && !req.is('application/json')) throw new AppError(415, 'Use application/json to import a document.');
    const initial = createDocumentSchema.safeParse(req.body ?? {});
    if (!initial.success) throw new AppError(400, initial.error.issues[0]?.message ?? 'Invalid initial document.');
    if (Date.now() - windowStart >= 60_000) {
      created = 0;
      windowStart = Date.now();
    }
    if (++created > 10) throw new AppError(429, 'Please wait before creating more documents.');
    const snapshot = store.create(initial.data);
    res.status(201).json({ ...snapshot, state: encode(snapshot.state) });
  });
  app.get('/api/documents/:id', (req, res) => {
    const snapshot = store.get(documentId.parse(req.params.id));
    res.set('Cache-Control', 'no-store').json({ ...snapshot, state: encode(snapshot.state) });
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
  const staticDir = resolve(options.staticDir ?? 'dist');
  app.use(express.static(staticDir));
  app.get('/{*path}', (_req, res) => res.sendFile(resolve(staticDir, 'index.html')));
  const onError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    console.error('request_failed', error);
    const bodyError = typeof error === 'object' && error !== null && 'type' in error ? error.type : undefined;
    const status = error instanceof AppError ? error.status :
      bodyError === 'entity.too.large' ? 413 : error instanceof ZodError || bodyError === 'entity.parse.failed' ? 400 : 500;
    res.status(status).json({
      error: error instanceof AppError ? error.message :
        status === 413 ? 'Request body is too large.' :
        status === 400 ? 'Invalid request.' : 'Server operation failed. Changes may not be saved.',
    });
  };
  app.use(onError);
  const server = createServer(app);
  const closeCollaboration = attachCollaboration(server, store);
  return {
    server, store,
    close: async () => {
      closeCollaboration();
      await new Promise<void>((done, reject) => {
        server.close((error) => error ? reject(error) : done());
        server.closeAllConnections();
      });
      store.close();
    },
  };
}
