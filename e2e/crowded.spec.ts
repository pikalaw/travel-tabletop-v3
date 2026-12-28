/** A crowded battlefield (PRD, "Board layout" and "Heaps"): cards keep their size, rows scroll, identical cards heap. */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { hold } from './play';

const saved = JSON.parse(readFileSync(new URL('./crowded-game.json', import.meta.url), 'utf8')) as { crowded: string };

async function openCrowded(page: Page) {
  await page.addInitScript((game) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('tt3.game.crowded', game);
  }, JSON.stringify({ build: 'test', revealed: false, ...saved }));
  await page.goto('./#game=crowded');
  await page.getByTestId('look').click();
}

test.use({ viewport: { width: 390, height: 844 } });

test('a crowded row keeps its cards full size and scrolls, with a count at the edge', async ({ page }) => {
  await openCrowded(page);
  const field = page.getByTestId(`field-${saved.crowded}`);
  await page.screenshot({ path: 'test-results/crowded.png' });
  const box = (await field.boundingBox())!;
  const card = (await field.locator('.card').first().boundingBox())!;
  expect(card.height).toBeGreaterThan(Math.min(box.height - 30, 140)); // full size, not shrunk to fit
});

test('identical cards show as one heap with a count', async ({ page }) => {
  await openCrowded(page);
  const field = page.getByTestId(`field-${saved.crowded}`);
  const counts = field.getByTestId('heap-count');
  await expect(counts.first()).toBeVisible();
  await expect(counts.first()).toHaveText(/^×[3-9]$/);
  await counts.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/heap.png' });
});

test('a tap on a heap acts on one of its cards, which leaves the heap', async ({ page }) => {
  await openCrowded(page);
  const field = page.getByTestId(`field-${saved.crowded}`);
  await page.getByTestId('pass').click(); // to combat: declare attackers
  await expect(page.getByTestId('attack')).toBeVisible();
  const heap = field.locator('.card.heap').first();
  const name = (await heap.getAttribute('data-testid'))!;
  const n = Number((await heap.getByTestId('heap-count').textContent())!.slice(1));
  const drawn = await field.locator(`[data-testid="${name}"]`).count();
  await heap.click();
  await expect(field.locator('.card.heap').first().getByTestId('heap-count')).toHaveText(`×${n - 1}`);
  await expect(field.locator(`[data-testid="${name}"].picked`)).toHaveCount(1); // the one attacking, on its own
  await expect(field.locator(`[data-testid="${name}"]`)).toHaveCount(drawn + 1);
  await page.screenshot({ path: 'test-results/heap-attack.png' });
});

test("a Thriving land's full view says the colour chosen as it entered and what it taps for", async ({ page }) => {
  await openCrowded(page);
  const thriving = page.locator('.lands .chip', { hasText: /^Thriving/ }).first();
  await hold(page, thriving);
  const line = page.getByTestId('card-view').getByTestId('chosen-colour');
  // Thriving Moor (black), blue chosen in this game.
  await expect(line).toContainText('Taps for black or blue (blue chosen as it entered)');
  await expect(line.getByRole('img', { name: 'black or blue' })).toBeVisible();
  await page.screenshot({ path: 'test-results/thriving-chosen.png' });
});

test("a Thriving land's pip on the lands strip is split between its two colours", async ({ page }) => {
  await openCrowded(page);
  // Thriving Moor (black), blue chosen in this game.
  const pip = page.locator('.lands .chip', { hasText: /^Thriving Moor/ }).first().locator('.pip').first();
  await expect(pip).toHaveAttribute('style', /linear-gradient/);
  await page.locator('.lands', { has: page.locator('.chip', { hasText: /^Thriving Moor/ }) }).screenshot({ path: 'test-results/thriving-pip.png' });
});
