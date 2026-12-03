/**
 * Watching a finished game again (PRD, "Watching a finished game again"). The game is Lawrence's own
 * against Claude (e2e/finished-game.json): Katara resigns on turn 16.
 */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const saved = JSON.parse(readFileSync(new URL('./finished-game.json', import.meta.url), 'utf8')) as object;

test('a finished game replays stop by stop and turn by turn, with both hands open', async ({ page }) => {
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.finished', JSON.stringify({ build: 'test', ...game }));
  }, saved);
  await page.goto('./#game=finished');
  await page.getByTestId('replay-start').click();
  const bar = page.getByTestId('replay');
  await expect(bar).toContainText('Before the game');
  await expect(page.getByTestId('replay-back')).toBeDisabled();

  await page.getByTestId('replay-next').click();
  await expect(bar).toContainText('Claude mulligans');
  await page.getByTestId('replay-turn-next').click();
  await expect(bar).toContainText('Turn 1 · Claude plays Thriving Isle');
  await page.getByTestId('replay-turn-next').click();
  await expect(bar).toContainText('Turn 2');
  await page.getByTestId('replay-turn-back').click(); // at turn 2's start: back to turn 1's
  await expect(bar).toContainText('Turn 1 · Claude plays Thriving Isle');

  // Nothing is hidden after the game: Claude's Hand chip opens its hand as it was then.
  await page.getByTestId('hand-p2').click();
  await expect(page.getByText("Claude's hand")).toBeVisible();
  await expect(page.locator('.sheet img').first()).toBeVisible();
  await page.getByTestId('close-sheet').click();

  // Against Claude the person stays at the bottom: no flip.
  await expect(page.getByTestId('replay-flip')).toHaveCount(0);
  await expect(page.locator('.game')).toHaveAttribute('data-facing', 'p1');

  await page.getByTestId('replay-end').click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByTestId('replay-start')).toBeVisible();
});
