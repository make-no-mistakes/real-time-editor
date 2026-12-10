import { test, expect } from '@playwright/test';
import type { Locator, Page, Route } from '@playwright/test';
import { readFile } from 'node:fs/promises';

function documentText(editor: Locator) {
  return editor.evaluate((element) => [...element.querySelectorAll('.cm-line')].map((line) => {
    const copy = line.cloneNode(true);
    if (!(copy instanceof Element)) throw new Error('Expected editor line');
    copy.querySelectorAll('.cm-ySelectionCaret').forEach((cursor) => cursor.remove());
    return copy.textContent ?? '';
  }).join('\n'));
}

async function expectReadableLayout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const failures = await page.locator('.hero > p, article p, .help, .document-toolbar, .saved, .pending, .recent-list span, footer, footer a, .error')
    .evaluateAll((elements) => {
      function rgb(color: string) {
        const values = color.match(/[\d.]+/g)?.map(Number);
        if (!values || values.length < 3) throw new Error(`Unsupported computed color: ${color}`);
        return values;
      }
      function luminance(channels: number[]) {
        return channels.slice(0, 3).reduce((sum, value, index) => {
          const channel = value / 255;
          const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          return sum + linear * [0.2126, 0.7152, 0.0722][index]!;
        }, 0);
      }
      return elements.flatMap((element) => {
        let parent: Element | null = element;
        while (parent) {
          const background = rgb(getComputedStyle(parent).backgroundColor);
          if (background.length === 3 || background[3] === 1) {
            const a = luminance(rgb(getComputedStyle(element).color));
            const b = luminance(background);
            const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            return contrast >= 4.5 ? [] : [{ text: element.textContent?.slice(0, 60), contrast }];
          }
          parent = parent.parentElement;
        }
        throw new Error('Expected an opaque page background');
      });
    });
  expect(failures).toEqual([]);
}

test('create/share, remote cursors, concurrent edits, offline merge and reopen', async ({ browser, page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a document' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  const url = page.url();
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  other.on('pageerror', (error) => errors.push(error.message));
  try {
    await other.goto(url);
    await expect(other.getByRole('status')).toHaveText('Saved to server');
    await expect(page.getByRole('heading', { name: 'Untitled draft' })).toBeVisible();
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByLabel('Document title').fill('Collaboration notes');
    await page.getByRole('button', { name: 'Apply title' }).click();
    await expect(other.getByRole('heading', { name: 'Collaboration notes' })).toBeVisible();
    await page.getByLabel('Your name').fill('Alice');
    await other.getByLabel('Your name').fill('Bob');
    await expect(page.getByText('2 connected', { exact: true })).toBeVisible();
    await expect(other.locator('.badge').filter({ hasText: 'Alice' })).toBeVisible();
    const a = page.getByRole('textbox', { name: 'Document content' });
    const b = other.getByRole('textbox', { name: 'Document content' });
    await page.bringToFront();
    await a.click();
    await page.keyboard.insertText('Shared seed ');
    await expect.poll(() => documentText(b)).toBe('Shared seed ');
    await expect(other.locator('.cm-ySelectionCaret')).toBeVisible();
    await Promise.all([a.pressSequentially('ALPHA'), b.pressSequentially('BETA')]);
    await expect.poll(async () => (await documentText(a)) === (await documentText(b))).toBe(true);
    await expect(page.getByRole('status')).toHaveText('Saved to server');
    await expect(other.getByRole('status')).toHaveText('Saved to server');

    await page.context().setOffline(true);
    await expect(page.getByRole('status')).toContainText('Offline');
    await a.press('ControlOrMeta+End');
    await page.keyboard.insertText(' OFFLINE');
    await expect(page.getByRole('status')).toContainText('pending changes');
    await b.press('ControlOrMeta+Home');
    await b.press('Delete');
    await b.press('ControlOrMeta+End');
    await other.keyboard.insertText(' ONLINE');
    await expect(other.getByRole('status')).toHaveText('Saved to server');
    await page.context().setOffline(false);
    await expect(page.getByRole('status')).toHaveText('Saved to server');
    await expect.poll(async () => (await documentText(a)) === (await documentText(b))).toBe(true);
    await expect(a).toContainText('OFFLINE');
    await expect(a).toContainText('ONLINE');
    await expect(page.getByText('2 connected', { exact: true })).toBeVisible();
    const saved = await documentText(a);
    await page.reload();
    await expect(page.getByRole('status')).toHaveText('Saved to server');
    await expect(page.getByRole('heading', { name: 'Collaboration notes' })).toBeVisible();
    await expect(page).toHaveTitle('Collaboration notes - Shared Draft');
    await expect.poll(() => documentText(a)).toBe(saved);
    expect(errors).toEqual([]);
  } finally {
    await otherContext.close();
  }
});

test('mobile layout, dark theme and missing document errors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?clawpilotTheme=dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Create a document' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto('/d/00000000-0000-4000-8000-000000000001');
  await expect(page.getByRole('alert')).toContainText('Document not found');
  await expect(page.getByRole('link', { name: 'Back to home' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'Back to home' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('button', { name: 'Create a document' })).toBeVisible();
});

test('recent links are searchable, refresh across tabs and removal never deletes a document', async ({ page, context }) => {
  const home = await context.newPage();
  await home.goto('/');
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a document' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  const url = page.url();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByLabel('Document title').fill('Meeting notes');
  await page.getByRole('button', { name: 'Apply title' }).click();
  const editor = page.getByRole('textbox', { name: 'Document content' });
  await editor.click();
  await page.keyboard.insertText('Content must survive removing the bookmark.');
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  await expect(home.getByRole('link', { name: 'Meeting notes', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to home' }).click();
  await expect(page).toHaveURL('/');
  await page.getByLabel('Search recent documents').fill('missing');
  await expect(page.getByText('No matching recent documents.')).toBeVisible();
  await page.getByLabel('Search recent documents').fill('MEETING');
  await expect(page.getByRole('link', { name: 'Meeting notes', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Meeting notes', exact: true }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  await expect.poll(() => documentText(editor)).toBe('Content must survive removing the bookmark.');
  await page.getByRole('link', { name: 'Back to home' }).click();
  await home.getByRole('button', { name: 'Remove Meeting notes from recents' }).click();
  await expect(page.getByRole('link', { name: 'Meeting notes', exact: true })).toHaveCount(0);
  await page.goto(url);
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  await expect.poll(() => documentText(editor)).toBe('Content must survive removing the bookmark.');
  await home.close();
});

test('Back to home preserves the pending-edit warning on mobile', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a document' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  const url = page.url();
  const home = page.getByRole('link', { name: 'Back to home' });
  await expect(home).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy share link' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await context.setOffline(true);
  await expect(page.getByRole('status')).toContainText('Offline');
  const editor = page.getByRole('textbox', { name: 'Document content' });
  await editor.click();
  await page.keyboard.insertText('Keep this pending draft.');
  const warning = page.waitForEvent('dialog');
  const navigation = home.click();
  const dialog = await warning;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await navigation;
  await expect(page).toHaveURL(url);
  await expect.poll(() => documentText(editor)).toBe('Keep this pending draft.');
  await expect(page.getByRole('status')).toContainText('1 pending changes');
  await context.setOffline(false);
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  await home.click();
  await expect(page).toHaveURL('/');
  await page.getByRole('link', { name: 'Untitled draft', exact: true }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  await expect.poll(() => documentText(editor)).toBe('Keep this pending draft.');
});

test('corrupt or blocked recent storage is visible without preventing server saves', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('shared-draft.recents.v1', '{broken'));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Recent documents could not be stored or read');
  await page.getByRole('button', { name: 'Reset recent list' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Storage disabled', 'SecurityError'); };
  });
  await page.getByRole('button', { name: 'Create a document' }).click();
  await expect(page.getByRole('alert')).toContainText('Recent documents could not be stored or read');
  const editor = page.getByRole('textbox', { name: 'Document content' });
  await editor.click();
  await page.keyboard.insertText('Saved even when bookmarks are blocked.');
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  await page.reload();
  await expect.poll(() => documentText(editor)).toBe('Saved even when bookmarks are blocked.');
});

test('UTF-8 import persists a new document and download includes complete offscreen and pending text', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import .txt').setInputFiles({
    name: 'Binary.txt', mimeType: 'text/plain', buffer: Buffer.from([0, 1, 2]),
  });
  await expect(page.getByRole('alert')).toContainText('binary/control');
  await expect(page).not.toHaveURL(/\/d\//);
  const content = Array.from({ length: 250 }, (_, i) => `Line ${i}: Unicode \u4e16\u754c \u{1f642}`).join('\n');
  await page.getByLabel('Import .txt').setInputFiles({
    name: 'Imported notes.txt', mimeType: 'text/plain', buffer: Buffer.from(`\uFEFF${content.replace(/\n/g, '\r\n')}`),
  });
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  await expect(page.getByRole('heading', { name: 'Imported notes' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  const firstDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .txt' }).click();
  const saved = await firstDownload;
  expect(saved.suggestedFilename()).toBe('Imported notes.txt');
  expect(await readFile((await saved.path())!, 'utf8')).toBe(content);
  await page.context().setOffline(true);
  await expect(page.getByRole('status')).toContainText('Offline');
  const editor = page.getByRole('textbox', { name: 'Document content' });
  await editor.press('ControlOrMeta+End');
  await expect(editor.locator('.cm-line').filter({ hasText: 'Line 249:' })).toBeVisible();
  await editor.press('Enter');
  await page.keyboard.insertText('PENDING LOCAL TEXT');
  const offlineDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .txt' }).click();
  expect(await readFile((await (await offlineDownload).path())!, 'utf8')).toBe(`${content}\nPENDING LOCAL TEXT`);
  await expect(page.getByRole('status')).toContainText('pending changes');
  await expect(page.getByRole('status')).not.toHaveText('Saved to server');
  await page.context().setOffline(false);
  await expect(page.getByRole('status')).toHaveText('Saved to server');
});

test('Find/Replace and local Undo/Redo preserve remote edits and work on mobile in dark mode', async ({ browser, page }) => {
  const created = await page.request.post('/api/documents', { data: { title: 'Tool demo', text: 'alpha alpha' } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/d/${id}`);
  await expect(page.getByRole('status')).toHaveText('Saved to server');
  await expect(page.getByText('Autosave is on.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  const url = page.url();
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  try {
    await other.goto(url);
    await expect(other.getByRole('status')).toHaveText('Saved to server');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByLabel('Document title').fill('Tools renamed');
    await page.getByRole('button', { name: 'Apply title' }).click();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    const a = page.getByRole('textbox', { name: 'Document content' });
    const b = other.getByRole('textbox', { name: 'Document content' });
    await a.press('ControlOrMeta+End');
    await page.keyboard.insertText(' LOCAL');
    await expect.poll(() => documentText(b)).toBe('alpha alpha LOCAL');
    await b.press('ControlOrMeta+End');
    await other.keyboard.insertText(' REMOTE');
    await expect.poll(() => documentText(a)).toBe('alpha alpha LOCAL REMOTE');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => documentText(b)).toBe('alpha alpha REMOTE');
    await expect(page.getByRole('heading', { name: 'Tools renamed' })).toBeVisible();
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect.poll(() => documentText(b)).toBe('alpha alpha LOCAL REMOTE');
    await page.getByRole('button', { name: 'Find / Replace', exact: true }).click();
    await page.getByRole('textbox', { name: 'Find', exact: true }).fill('alpha');
    await page.getByRole('textbox', { name: 'Replace', exact: true }).fill('beta');
    await page.getByRole('button', { name: 'replace all', exact: true }).click();
    await expect.poll(() => documentText(b)).toBe('beta beta LOCAL REMOTE');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => documentText(b)).toBe('alpha alpha LOCAL REMOTE');
    await a.press('ControlOrMeta+Shift+Z');
    await expect.poll(() => documentText(b)).toBe('beta beta LOCAL REMOTE');
    await page.getByRole('button', { name: 'close', exact: true }).click();
    await a.press('ControlOrMeta+f');
    await expect(page.getByRole('textbox', { name: 'Find', exact: true })).toBeFocused();
    await expect(page.getByRole('status')).toHaveText('Saved to server');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${url}?clawpilotTheme=dark`);
    await expect(page.getByRole('status')).toHaveText('Saved to server');
    await page.getByRole('button', { name: 'Find / Replace', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByRole('textbox', { name: 'Replace', exact: true })).toBeVisible();
  } finally {
    await otherContext.close();
  }
});

test('import is keyboard accessible and blocks duplicate actions while creating the document', async ({ page }) => {
  await page.goto('/');
  const create = page.locator('.create-actions > button');
  const upload = page.getByLabel('Import .txt');
  const captured: { route?: Route } = {};
  await page.route('**/api/documents', (route) => { captured.route = route; });
  try {
    await create.focus();
    await page.keyboard.press('Tab');
    await expect(upload).toBeFocused();
    await expect(page.locator('.file-import')).toHaveCSS('outline-style', 'solid');
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await chooser).setFiles({
      name: 'Keyboard import.txt', mimeType: 'text/plain', buffer: Buffer.from('Imported with the keyboard.'),
    });
    await expect(create).toBeDisabled();
    await expect(upload).toBeDisabled();
    await expect.poll(() => Boolean(captured.route)).toBe(true);
    if (!captured.route) throw new Error('Expected an import request');
    await captured.route.continue();
    delete captured.route;
    await expect(page.getByRole('status')).toHaveText('Saved to server');
    await expect(page.getByRole('heading', { name: 'Keyboard import' })).toBeVisible();
    await expect.poll(() => documentText(page.getByRole('textbox', { name: 'Document content' })))
      .toBe('Imported with the keyboard.');
  } finally {
    if (captured.route) await captured.route.abort();
    await page.unroute('**/api/documents');
  }
});

test('responsive UI keeps actions aligned and text readable across themes and long content', async ({ page }) => {
  test.setTimeout(60_000);
  const title = 'W'.repeat(120);
  const created = await page.request.post('/api/documents', { data: { title, text: 'Responsive UI sample.' } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Recent on this browser' })).toBeVisible();
      const create = await page.getByRole('button', { name: 'Create a document' }).boundingBox();
      const upload = await page.locator('.file-import').boundingBox();
      if (!create || !upload) throw new Error('Expected visible create/import controls');
      expect(Math.abs(create.height - upload.height)).toBeLessThan(1);
      if (width > 480) {
        expect(Math.abs(create.y - upload.y)).toBeLessThan(1);
      } else {
        expect(upload.y).toBeGreaterThanOrEqual(create.y + create.height);
        expect(Math.abs(create.x - upload.x)).toBeLessThan(1);
        expect(Math.abs(create.width - upload.width)).toBeLessThan(1);
      }
      await expectReadableLayout(page);

      await page.goto(`/d/${id}`);
      await expect(page.getByRole('status')).toHaveText('Saved to server');
      await page.getByLabel('Your name').fill('W'.repeat(32));
      await expect(page.locator('.badge')).toHaveText('W'.repeat(32));
      await page.getByRole('button', { name: 'Rename', exact: true }).click();
      await page.getByLabel('Document title').fill('');
      await page.getByRole('button', { name: 'Apply title' }).click();
      await expect(page.getByRole('alert')).toContainText('Enter a title');
      await page.getByRole('button', { name: 'Find / Replace', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Replace', exact: true })).toBeVisible();
      await expectReadableLayout(page);

      await page.getByRole('link', { name: 'Back to home' }).click();
      await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
      await expectReadableLayout(page);
      await page.goto('/d/00000000-0000-4000-8000-000000000001');
      await expect(page.getByRole('alert')).toContainText('Document not found');
      await expectReadableLayout(page);
    }
  }
});
