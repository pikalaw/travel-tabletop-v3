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

test("a finished game against Claude gets one review, after a confirmation, and reads it again; a game between two people has no Review", async ({ page }) => {
  const open = async (game: object) => {
    await page.goto('./');
    await page.evaluate((g) => {
      localStorage.clear();
      localStorage.setItem('tt3.claude.standin', '1');
      localStorage.setItem('tt3.game.finished', JSON.stringify({ build: 'test', ...g }));
    }, game);
    await page.goto('./#game=finished');
  };
  await open(saved);
  const button = page.getByTestId('review-start');
  await expect(button).toHaveText('📝 Review');
  // Are you sure? Cancel asks nothing.
  await button.click();
  await expect(page.getByTestId('confirm-review')).toBeVisible();
  await page.getByTestId('review-close').click();
  await expect(button).toHaveText('📝 Review');
  // Confirmed: the review shows in its sheet, and the button then reads it again.
  await button.click();
  await page.getByTestId('confirm-review').click();
  await expect(page.getByTestId('review-text')).toContainText(/\(stand-in\) review of \d+ lines/);
  await expect(page.getByTestId('confirm-review')).toHaveCount(0);
  await page.getByTestId('review-close').click();
  await expect(button).toHaveText('📝 Read');
  // Saved with the game: after opening it again, the button shows the same review and asks nothing.
  await page.reload();
  await page.getByTestId('review-start').click();
  await expect(page.getByTestId('review-text')).toContainText(/\(stand-in\) review of \d+ lines/);
  await expect(page.getByTestId('confirm-review')).toHaveCount(0);

  const { spec } = saved as { spec: Record<string, unknown> };
  const { seats: _claude, ...twoPeople } = spec;
  await open({ ...saved, spec: twoPeople });
  await expect(page.getByTestId('replay-start')).toBeVisible();
  await expect(page.getByTestId('review-start')).toHaveCount(0);
});
