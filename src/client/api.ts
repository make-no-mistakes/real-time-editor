import { documentResponse } from '../shared/protocol.ts';

export async function request(url: string, options?: RequestInit) {
  const response = await fetch(url, options);
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && 'error' in body &&
      typeof body.error === 'string' ? body.error : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return documentResponse.parse(body);
}
