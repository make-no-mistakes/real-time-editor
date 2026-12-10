import { performance } from 'node:perf_hooks';
import { cpus, platform, release, tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import * as Y from 'yjs';
import { CollaborationProvider } from '../src/client/provider.ts';
import { encode } from '../src/shared/protocol.ts';
import { startServer, waitFor } from '../tests/helpers.ts';

function parameter(name: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Invalid ${name}: expected ${min}..${max}`);
  return value;
}
const clientCount = parameter('CLIENTS', 3, 2, 10);
const initialCharacters = parameter('DOCUMENT_CHARS', 10_000, 0, 50_000);
const rate = parameter('EDITS_PER_SECOND', 20, 1, 100);
const seconds = parameter('DURATION_SECONDS', 5, 1, 60);
const directory = mkdtempSync(join(tmpdir(), 'editor-benchmark-'));
const server = await startServer(join(directory, 'benchmark.sqlite'));
const seed = new Y.Doc();
const clients: { provider: CollaborationProvider; sent: number; saved: boolean }[] = [];
interface Measurement {
  marker: string; writer: number; seq: number; start: number;
  seen: Set<number>; syncMs?: number; ackMs?: number;
}
const measurements: Measurement[] = [];
try {
  const snapshot = server.store.create();
  seed.getText('content').insert(0, 'x'.repeat(initialCharacters));
  const persisted = server.store.merge(snapshot.id, Y.encodeStateAsUpdate(seed));
  for (let i = 0; i < clientCount; i++) {
    const client = {
      sent: 0, saved: false,
      provider: new CollaborationProvider({
        id: snapshot.id, initialState: encode(persisted.state), baseUrl: server.url,
        name: `Benchmark ${i + 1}`, onPresence: () => {},
        onStatus: (status) => {
          const current = clients[i];
          if (!current) return;
          current.saved = status.phase === 'saved';
          if (status.error) throw new Error(status.error);
          const acknowledged = current.sent - status.pending;
          for (const sample of measurements) {
            if (sample.writer === i && sample.seq <= acknowledged && sample.ackMs === undefined) {
              sample.ackMs = performance.now() - sample.start;
            }
          }
        },
      }),
    };
    clients.push(client);
    client.provider.doc.on('update', () => {
      const text = client.provider.doc.getText('content').toString();
      for (const sample of measurements) {
        if (sample.syncMs === undefined && text.includes(sample.marker)) {
          sample.seen.add(i);
          if (sample.seen.size === clientCount) sample.syncMs = performance.now() - sample.start;
        }
      }
    });
  }
  await waitFor(() => clients.every((client) => client.saved), 'Benchmark clients did not synchronize');
  const start = performance.now();
  for (let index = 0; index < rate * seconds; index++) {
    await setTimeout(Math.max(0, start + index * 1000 / rate - performance.now()));
    const writer = index % clientCount;
    const client = clients[writer]!;
    const marker = `~${String(index).padStart(6, '0')}~`;
    measurements.push({ marker, writer, seq: ++client.sent, start: performance.now(), seen: new Set() });
    const text = client.provider.doc.getText('content');
    text.insert(text.length, marker);
  }
  await waitFor(() => measurements.every((sample) => sample.syncMs !== undefined && sample.ackMs !== undefined),
    'Benchmark timed out waiting for convergence/persistence', 15_000);
  const elapsed = performance.now() - start;
  const finalTexts = clients.map((client) => client.provider.doc.getText('content').toString());
  if (!finalTexts.every((text) => text === finalTexts[0])) throw new Error('Benchmark replicas diverged');
  const diskDoc = new Y.Doc();
  Y.applyUpdate(diskDoc, server.store.get(snapshot.id).state);
  if (diskDoc.getText('content').toString() !== finalTexts[0]) throw new Error('Benchmark persisted state differs');
  diskDoc.destroy();
  function summary(values: number[]) {
    values.sort((a, b) => a - b);
    const percentile = (fraction: number) => Number(values[Math.ceil(values.length * fraction) - 1]!.toFixed(2));
    return { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: percentile(1) };
  }
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(),
    environment: { node: process.version, os: `${platform()} ${release()}`, cpu: cpus()[0]?.model },
    transport: 'loopback WebSocket; clients and server in one process',
    persistence: 'temporary on-disk SQLite; journal DELETE; synchronous FULL',
    clients: clientCount, initialCharacters, finalCharacters: finalTexts[0]!.length,
    editPayloadCharacters: 8, targetEditsPerSecond: rate, plannedDurationSeconds: seconds,
    completedEdits: measurements.length, elapsedMs: Number(elapsed.toFixed(2)),
    achievedEditsPerSecond: Number((measurements.length / (elapsed / 1000)).toFixed(2)),
    convergenceMs: summary(measurements.map((sample) => sample.syncMs!)),
    persistenceAckMs: summary(measurements.map((sample) => sample.ackMs!)),
    identicalReplicasAndDisk: true,
  }, null, 2));
} finally {
  for (const client of clients) client.provider.destroy();
  seed.destroy();
  await server.close();
  rmSync(directory, { recursive: true });
}
