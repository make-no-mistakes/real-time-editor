import { z } from 'zod';

export const MAX_STATE_BYTES = 1024 * 1024;
export const MAX_TEXT_LENGTH = 100_000;
export const documentId = z.string().uuid();
export const binary = z.string().max(Math.ceil(MAX_STATE_BYTES / 3) * 4)
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/);
export const documentResponse = z.object({
  id: documentId,
  state: binary,
  updatedAt: z.number(),
});

const sequence = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('update'), seq: sequence, update: binary }),
  z.object({ type: z.literal('awareness'), update: binary.max(8192) }),
]);
export const serverMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sync'), state: binary }),
  z.object({ type: z.literal('update'), update: binary }),
  z.object({ type: z.literal('ack'), seq: sequence }),
  z.object({ type: z.literal('awareness'), update: binary.max(256 * 1024) }),
  z.object({ type: z.literal('error'), message: z.string(), retryable: z.boolean() }),
]);
export type ServerMessage = z.infer<typeof serverMessage>;

const itemId = z.object({ client: sequence, clock: sequence });
const relativePosition = z.object({
  type: itemId.nullable().optional(),
  tname: z.literal('content').nullable().optional(),
  item: itemId.nullable().optional(),
  assoc: z.number().int().optional(),
});
export const presenceState = z.object({
  user: z.object({
    name: z.string().min(1).max(32),
    color: z.literal('var(--cp-accent)'),
    colorLight: z.literal('var(--cp-highlight)'),
  }),
  cursor: z.object({ anchor: relativePosition, head: relativePosition }).nullable().optional(),
}).nullable();

export function encode(bytes: Uint8Array): string {
  let value = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    value += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(value);
}

export function decode(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
