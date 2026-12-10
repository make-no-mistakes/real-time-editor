import { z } from 'zod';

export const MAX_STATE_BYTES = 1024 * 1024;
export const MAX_TEXT_LENGTH = 100_000;
export const documentId = z.string().uuid();
export const binary = z.string().max(Math.ceil(MAX_STATE_BYTES / 3) * 4)
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/);
export const updateRequest = z.object({ update: binary });
export const documentResponse = z.object({
  id: documentId,
  state: binary,
  updatedAt: z.number(),
});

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
