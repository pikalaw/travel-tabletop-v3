/**
 * Choosing lands (PRD, "Choosing lands", "Mana as dots"): the full view shows the payment as dots,
 * "Cast, choosing lands…" and a drop on Choose lands open the payment panel, and the chosen lands
 * are the ones tapped. The game is Lawrence's own (e2e/airbended-game.json): turn 12, his main
 * phase, Boar-q-pine ({2}{R}) in hand, White Lotus Hideout, a Mountain and two Swamps untapped.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { hold } from './play';

const saved = JSON.parse(readFileSync(new URL('./airbended-game.json', import.meta.url), 'utf8')) as { spec: { id: string } };

async function open(page: Page) {
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.airbended', JSON.stringify({ build: 'test', ...game }));
  }, saved);
  await page.goto('./#game=airbended');
  await expect(page.getByTestId('handcard-Boar-q-pine')).toBeVisible();
}

/** The last cast in the saved game: what it paid with. */
const lastCast = (page: Page) => page.evaluate(() => {
  const g = JSON.parse(localStorage.getItem('tt3.game.airbended')!) as { choices: { choice: { kind: string; payment?: string[] } }[] };
  return [...g.choices].reverse().find((c) => c.choice.kind === 'cast')?.choice ?? null;
});

test('the full view shows the payment as dots; Cast, choosing lands… opens the panel, and the chosen lands pay', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  await hold(page, page.getByTestId('handcard-Boar-q-pine'));
  const view = page.getByTestId('card-view');
  await expect(view).toBeVisible();
  // The app's payment: three dots under Cast (Hideout, Mountain, a Swamp).
  await expect(view.getByTestId('taps').locator('.mdot')).toHaveCount(3);
  await page.screenshot({ path: 'test-results/payment-full-view.png' });
  await view.getByTestId('action-castChoosing').click();
  const panel = page.getByTestId('payment');
  await expect(panel).toBeVisible();
  // The cost as dots, never letters; it pays as opened.
  await expect(panel.getByTestId('pay-cost').locator('.mdot')).toHaveCount(2);
  await expect(panel.getByTestId('pay-cost')).not.toContainText('{');
  await expect(panel.getByTestId('pay-status')).toHaveText('Pays ✓');
  await page.screenshot({ path: 'test-results/payment-panel.png' });
  // Keep the Hideout: one generic short, and Cast waits.
  await panel.getByTestId('pay-dot-White Lotus Hideout').click();
  await expect(panel.getByTestId('pay-status')).toContainText('Still needs');
  await expect(panel.getByTestId('confirm')).toBeDisabled();
  // Tap the other Swamp instead: it pays again.
  const swamps = panel.getByTestId('pay-dot-Swamp');
  await expect(swamps).toHaveCount(2);
  for (let i = 0; i < 2; i++) if ((await swamps.nth(i).getAttribute('aria-pressed')) === 'false') await swamps.nth(i).click();
  await expect(panel.getByTestId('pay-status')).toHaveText('Pays ✓');
  await page.screenshot({ path: 'test-results/payment-panel-changed.png' });
  await panel.getByTestId('confirm').click();
  await expect(page.locator('.prompt')).toContainText('Boar-q-pine resolves');
  // The cast carried the chosen sources: both Swamps and the Mountain, not the Hideout.
  const cast = await lastCast(page);
  expect(cast?.payment).toHaveLength(3);
  expect(cast?.payment).not.toContain('o137');
  expect(errors).toEqual([]);
});

test('dragging a card lights the lands that would pay it; a drop on Choose lands opens the panel', async ({ page }) => {
  await open(page);
  const card = (await page.getByTestId('handcard-Boar-q-pine').boundingBox())!;
  await page.mouse.move(card.x + card.width / 2, card.y + 20);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width / 2, card.y - 40, { steps: 5 });
  const lands = page.getByTestId('lands-p1');
  await expect(lands).toHaveClass(/dragging/);
  await expect(lands.locator('.chip.paying')).toHaveCount(3); // Hideout, Mountain, Swamps: three chips lit
  const zone = (await page.getByTestId('choose-lands').boundingBox())!;
  await page.screenshot({ path: 'test-results/payment-dragging.png' });
  await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('payment')).toBeVisible();
  await expect(page.getByTestId('pay-status')).toHaveText('Pays ✓');
  // Cancel puts it back with nothing changed.
  await page.getByTestId('cancel').click();
  await expect(page.getByTestId('payment')).toHaveCount(0);
  await expect(page.getByTestId('handcard-Boar-q-pine')).toBeVisible();
  expect(await lastCast(page)).not.toMatchObject({ payment: expect.anything() });
});

test('a plain drop still casts at once, with the lit lands', async ({ page }) => {
  await open(page);
  const card = (await page.getByTestId('handcard-Boar-q-pine').boundingBox())!;
  const field = (await page.locator('.half.me .field').first().boundingBox())!;
  await page.mouse.move(card.x + card.width / 2, card.y + 20);
  await page.mouse.down();
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('payment')).toHaveCount(0);
  await expect(page.locator('.prompt')).toContainText('Boar-q-pine resolves');
  expect((await lastCast(page))?.payment).toBeUndefined();
});
