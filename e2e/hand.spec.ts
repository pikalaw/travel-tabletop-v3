/** The hand row (PRD, Board layout): folded away while hidden, and while empty. */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('an empty hand folds its row away; the board takes the room', async ({ page }) => {
  // Lawrence's game of Dec 2 at turn 11, his hand empty (e2e/cycle-sacrifice-game.json).
  const game = JSON.parse(readFileSync(new URL('./cycle-sacrifice-game.json', import.meta.url), 'utf8')) as object;
  await page.goto('./');
  await page.evaluate((g) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.cycle-sacrifice', JSON.stringify({ build: 'test', ...g }));
  }, game);
  await page.goto('./#game=cycle-sacrifice');
  await expect(page.getByTestId('hand-p1')).toContainText('Hand 0');
  await expect(page.getByTestId('hand-folded')).toBeVisible();
  await expect(page.locator('.hand:not(.folded)')).toHaveCount(0);
  await expect(page.getByTestId('hand-p1')).not.toContainText('hidden');
  await page.screenshot({ path: 'test-results/hand-empty.png' });
});
