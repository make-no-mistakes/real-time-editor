import { z } from 'zod';
import type * as Y from 'yjs';

export const DEFAULT_TITLE = 'Untitled draft';
export const MAX_TITLE_LENGTH = 120;
export const titleSchema = z.string().trim().min(1).max(MAX_TITLE_LENGTH)
  .regex(/^[^\u0000-\u001f\u007f]*$/, 'Titles cannot contain control characters.');

export function getDocumentTitle(doc: Y.Doc): string {
  const title: unknown = doc.getMap('metadata').get('title');
  return title === undefined ? DEFAULT_TITLE : titleSchema.parse(title);
}
