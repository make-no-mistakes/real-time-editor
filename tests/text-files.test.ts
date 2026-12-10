import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTextFile, textFilename } from '../src/client/text-files.ts';
import { MAX_IMPORT_BYTES } from '../src/shared/document.ts';

test('import preserves Unicode, strips one BOM, normalizes newlines and accepts empty text', async () => {
  const imported = await readTextFile(new File(['\uFEFFHello \u4e16\u754c \u{1f642}\r\nNext\rLast'], 'Notes.TXT'));
  assert.deepEqual(imported, { title: 'Notes', text: 'Hello \u4e16\u754c \u{1f642}\nNext\nLast' });
  assert.deepEqual(await readTextFile(new File([], 'Empty.txt')), { title: 'Empty', text: '' });
  assert.equal((await readTextFile(new File(['\uFEFF\uFEFFcontent'], 'BOM.txt'))).text, '\uFEFFcontent');
});

test('import rejects invalid encoding, binary controls, wrong extension, bytes and text limits', async () => {
  await assert.rejects(readTextFile(new File([new Uint8Array([0xc3, 0x28])], 'Bad.txt')), /UTF-8/);
  await assert.rejects(readTextFile(new File(['a\u0000b'], 'Binary.txt')), /binary\/control/);
  await assert.rejects(readTextFile(new File(['text'], 'Document.pdf')), /\.txt/);
  await assert.rejects(readTextFile(new File(['x'.repeat(MAX_IMPORT_BYTES + 1)], 'Big.txt')), /400,000-byte/);
  await assert.rejects(readTextFile(new File(['x'.repeat(100_001)], 'Long.txt')), /100,000 characters/);
  assert.equal((await readTextFile(new File(['x'.repeat(100_000)], 'Boundary.txt'))).text.length, 100_000);
});

test('download filenames cannot become paths or reserved device names', () => {
  assert.equal(textFilename('../report\\draft:*?"<>|'), '..-report-draft-------.txt');
  assert.equal(textFilename('CON'), '_CON.txt');
  assert.equal(textFilename('LPT1.notes'), '_LPT1.notes.txt');
  assert.equal(textFilename('... '), 'Untitled draft.txt');
  assert.equal(textFilename('Meeting notes'), 'Meeting notes.txt');
});
