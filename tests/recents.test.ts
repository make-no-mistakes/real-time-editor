import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readRecents, RECENTS_KEY, rememberDocument, removeRecent, resetRecents } from '../src/client/recents.ts';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

test('recents cap older links, update rather than duplicate, and remove only the selected entry', () => {
  const storage = memoryStorage();
  const entries = Array.from({ length: 32 }, (_, i) => ({ id: randomUUID(), title: `Title ${i}`, visitedAt: i }));
  for (const entry of entries) rememberDocument(entry, storage);
  assert.equal(readRecents(storage).length, 30);
  assert.equal(readRecents(storage).some((entry) => entry.id === entries[0]!.id), false);
  const renamed = { ...entries[2]!, title: 'Renamed', visitedAt: 50 };
  rememberDocument(renamed, storage);
  assert.deepEqual(readRecents(storage)[0], renamed);
  assert.equal(readRecents(storage).length, 30);
  removeRecent(renamed.id, storage);
  assert.equal(readRecents(storage).length, 29);
  assert.equal(readRecents(storage).some((entry) => entry.id === renamed.id), false);
});

test('corrupt/version-mismatched storage is explicit and can be reset without touching other keys', () => {
  const storage = memoryStorage();
  storage.setItem('unrelated', 'preserve');
  for (const raw of ['not json', '{"version":2,"items":[]}', '{"version":1,"items":[{"id":"../unsafe"}]}']) {
    storage.setItem(RECENTS_KEY, raw);
    assert.throws(() => readRecents(storage));
    assert.throws(() => rememberDocument({ id: randomUUID(), title: 'New', visitedAt: 1 }, storage));
    assert.equal(storage.getItem(RECENTS_KEY), raw);
  }
  resetRecents(storage);
  assert.deepEqual(readRecents(storage), []);
  assert.equal(storage.getItem('unrelated'), 'preserve');
});

test('unavailable storage is not treated as a successful bookmark write', () => {
  const storage = memoryStorage();
  storage.setItem = () => { throw new Error('Storage disabled'); };
  assert.throws(() => rememberDocument({ id: randomUUID(), title: 'New', visitedAt: 1 }, storage), /Storage disabled/);
});
