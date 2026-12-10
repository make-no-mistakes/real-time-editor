import { z } from 'zod';
import type * as Y from 'yjs';
import { MAX_TEXT_LENGTH } from './protocol.ts';

export const DEFAULT_TITLE = 'Untitled draft';
export const MAX_TITLE_LENGTH = 120;
export const titleSchema = z.string().trim().min(1).max(MAX_TITLE_LENGTH)
  .regex(/^[^\u0000-\u001f\u007f]*$/, 'Titles cannot contain control characters.');
export const MAX_IMPORT_BYTES = 400_000;
export const importTextSchema = z.string().max(MAX_TEXT_LENGTH * 2 + 1, 'Text exceeds the document limit.')
  .transform((value) => value.replace(/\r\n?/g, '\n'))
  .pipe(z.string().max(MAX_TEXT_LENGTH, 'Text exceeds 100,000 characters.')
    .regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/, 'File contains binary/control characters.')
    .refine((value) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(new TextEncoder().encode(value)) === value, 'Text contains invalid Unicode.'));
export const createDocumentSchema = z.object({
  title: titleSchema.optional(),
  text: importTextSchema.optional(),
}).strict();
export type NewDocument = z.input<typeof createDocumentSchema>;

export function getDocumentTitle(doc: Y.Doc): string {
  const title: unknown = doc.getMap('metadata').get('title');
  return title === undefined ? DEFAULT_TITLE : titleSchema.parse(title);
}
