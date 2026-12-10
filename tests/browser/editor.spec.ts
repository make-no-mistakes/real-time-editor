import { test, expect } from '@playwright/test';
import type { Locator } from '@playwright/test';

function documentText(editor: Locator) {
  return editor.evaluate((element) => [...element.querySelectorAll('.cm-line')].map((line) => {
    const copy = line.cloneNode(true);
    if (!(copy instanceof Element)) throw new Error('Expected editor line');
    copy.querySelectorAll('.cm-ySelectionCaret').forEach((cursor) => cursor.remove());
    return copy.textContent ?? '';
  }).join('\n'));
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
});
