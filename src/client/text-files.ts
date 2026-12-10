import { DEFAULT_TITLE, importTextSchema, MAX_IMPORT_BYTES, MAX_TITLE_LENGTH, titleSchema } from '../shared/document.ts';

export async function readTextFile(file: File): Promise<{ title: string; text: string }> {
  if (!/\.txt$/i.test(file.name)) throw new Error('Choose a UTF-8 .txt file.');
  if (file.size > MAX_IMPORT_BYTES) throw new Error('File exceeds the 400,000-byte import limit.');
  const bytes = await file.arrayBuffer();
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('File must be valid UTF-8 text.');
  }
  const parsed = importTextSchema.safeParse(decoded);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Invalid text file.');
  const title = file.name.replace(/\.txt$/i, '').trim().slice(0, MAX_TITLE_LENGTH).replace(/[\uD800-\uDBFF]$/, '') || DEFAULT_TITLE;
  const parsedTitle = titleSchema.safeParse(title);
  if (!parsedTitle.success) throw new Error('Use a filename without control characters.');
  return { title: parsedTitle.data, text: parsed.data };
}

export function textFilename(title: string): string {
  let name = title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-').trim()
    .slice(0, MAX_TITLE_LENGTH).replace(/[\uD800-\uDBFF]$/, '').replace(/[. ]+$/, '') || DEFAULT_TITLE;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `_${name}`;
  return `${name}.txt`;
}

export function downloadText(title: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = textFilename(title);
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
