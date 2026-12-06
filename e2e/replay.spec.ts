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

test("a finished game's footer buttons are icons: holding one says what it does, and doesn't press it", async ({ page }) => {
  await page.goto('./');
  await page.evaluate((g) => { localStorage.clear(); localStorage.setItem('tt3.game.finished', JSON.stringify({ build: 'test', ...g })); }, saved);
  await page.goto('./#game=finished');
  const b = (await page.getByTestId('replay-start').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
  await page.waitForTimeout(700);
  await expect(page.getByTestId('tip')).toHaveText('Replay: watch the game again, one step at a time.');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
  await expect(page.getByTestId('replay')).toHaveCount(0); // holding didn't start the replay
});

test("a finished game's footer: the result whole, the buttons beside it while they fit and under it when they don't", async ({ page }) => {
  const open = async (p2: string) => {
    const { spec } = saved as { spec: { names: Record<string, string> } };
    await page.goto('./');
    await page.evaluate((g) => { localStorage.clear(); localStorage.setItem('tt3.game.finished', JSON.stringify({ build: 'test', ...g })); }, { ...saved, spec: { ...spec, names: { ...spec.names, p2 } } });
    await page.goto('./#game=finished');
    await expect(page.getByTestId('result')).toBeVisible();
  };
  const whole = () => page.getByTestId('result').evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight);
  const rows = async () => {
    const r = (await page.getByTestId('result').boundingBox())!;
    const h = (await page.getByTestId('home').boundingBox())!;
    return h.y >= r.y + r.height ? 2 : 1;
  };
  // A phone held upright: five buttons leave too little room, so the result takes its own row.
  await open('The Trash-Talker of Ba Sing Se');
  await expect(page.getByTestId('result')).toContainText('The Trash-Talker of Ba Sing Se');
  expect(await whole()).toBe(true);
  expect(await rows()).toBe(2);
  await page.screenshot({ path: 'test-results/finished-footer-wrapped.png' });
  // A tablet held upright: the same result fits beside the buttons, in one row.
  await page.setViewportSize({ width: 820, height: 1180 });
  await open('The Trash-Talker of Ba Sing Se');
  expect(await whole()).toBe(true);
  expect(await rows()).toBe(1);
});
