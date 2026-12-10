import { z } from 'zod';
import { documentId } from '../shared/protocol.ts';
import { titleSchema } from '../shared/document.ts';

export const RECENTS_KEY = 'shared-draft.recents.v1';
export const RECENTS_LIMIT = 30;
export const RECENTS_ERROR = 'Recent documents could not be stored or read on this browser. Your server-saved documents are unaffected; keep their links. You can reset this browser list.';
const recentSchema = z.object({
  id: documentId,
  title: titleSchema,
  visitedAt: z.number().int().nonnegative(),
}).strict();
const storedSchema = z.object({
  version: z.literal(1),
  items: z.array(recentSchema).max(RECENTS_LIMIT)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
}).strict();
export type RecentDocument = z.infer<typeof recentSchema>;
type RecentStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readRecents(storage: RecentStorage = localStorage): RecentDocument[] {
  const raw = storage.getItem(RECENTS_KEY);
  if (raw === null) return [];
  return storedSchema.parse(JSON.parse(raw)).items.sort((a, b) => b.visitedAt - a.visitedAt);
}

export function rememberDocument(document: RecentDocument, storage: RecentStorage = localStorage): void {
  const entry = recentSchema.parse(document);
  const items = [entry, ...readRecents(storage).filter((item) => item.id !== entry.id)]
    .sort((a, b) => b.visitedAt - a.visitedAt).slice(0, RECENTS_LIMIT);
  storage.setItem(RECENTS_KEY, JSON.stringify({ version: 1, items }));
}

export function removeRecent(id: string, storage: RecentStorage = localStorage): void {
  const items = readRecents(storage).filter((item) => item.id !== id);
  storage.setItem(RECENTS_KEY, JSON.stringify({ version: 1, items }));
}

export function resetRecents(storage: RecentStorage = localStorage): void {
  storage.removeItem(RECENTS_KEY);
}
