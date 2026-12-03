/** Touch: only a long press opens a card's full view, and the press's own click doesn't close it or press Cast. */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

test.use({ hasTouch: true, isMobile: true });

async function toLawrencesTurn(page: Page) {
  await page.goto('./?seed=7');
  await page.evaluate(() => localStorage.clear());
  await page.goto('./?seed=7');
  await page.getByTestId('new-game').tap();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).tap();
  await page.getByTestId('tab-p2').tap();
  for (const id of ['bb-waterbending', 'bb-allies', 'bb-spells']) await page.getByTestId(`packet-p2-${id}`).tap();
  await page.getByTestId('start').tap();
  await page.getByTestId('play-first').tap();
  for (let k = 0; k < 2; k++) { await page.getByTestId('look').tap(); await page.getByTestId('keep').tap(); }
  await page.getByTestId('look').tap();
}

/** A one-finger swipe on the full view's picture, by (dx, dy). */
async function swipe(page: Page, dx: number, dy: number) {
  const b = (await page.getByTestId('full-img').boundingBox())!;
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(250);
}

test("a tap on a card in hand doesn't open it, it says how to play it; a long press opens it and leaves it open", async ({ page }) => {
  await toLawrencesTurn(page);
  await page.locator('.hand .card').first().tap();
  await expect(page.getByTestId('toast')).toContainText('hold it to see it');
  await expect(page.getByTestId('card-view')).toHaveCount(0);
  for (const card of await page.locator('.hand .card').all()) {
    await longPress(page, card);
    await expect(page.getByTestId('card-view')).toBeVisible();
    await expect(page.getByTestId('confirm')).toHaveCount(0);
    await page.getByTestId('close-view').tap();
    await expect(page.getByTestId('card-view')).toHaveCount(0);
  }
});

test('swipes on the full view: sideways steps through the hand, down closes, up plays or casts', async ({ page }) => {
  await toLawrencesTurn(page);
  const names = await page.locator('.hand .card img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).alt));
  await longPress(page, page.locator('.hand .card').first());
  await expect(page.getByTestId('full-img')).toHaveAttribute('alt', names[0]!);
  await swipe(page, -120, 0);
  await expect(page.getByTestId('full-img')).toHaveAttribute('alt', names[1]!);
  await swipe(page, 120, 0);
  await expect(page.getByTestId('full-img')).toHaveAttribute('alt', names[0]!);
  await swipe(page, 0, 150);
  await expect(page.getByTestId('card-view')).toHaveCount(0);
  // swipe up on a land plays it
  await longPress(page, page.getByTestId('handcard-Mountain').first());
  await swipe(page, 0, -150);
  await expect(page.getByTestId('card-view')).toHaveCount(0);
  await expect(page.getByTestId('lands-p1')).toContainText('Mountain');
});

test('holding a button shows its tip; lifting hides it, and the button is not pressed', async ({ page }) => {
  await page.goto('./?seed=7');
  await page.evaluate(() => localStorage.clear());
  await page.goto('./?seed=7');
  await page.getByTestId('new-game').tap();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).tap();
  await page.getByTestId('tab-p2').tap();
  for (const id of ['bb-waterbending', 'bb-allies', 'bb-spells']) await page.getByTestId(`packet-p2-${id}`).tap();
  await page.getByTestId('start').tap();
  await page.getByTestId('play-first').tap();
  const b = (await page.getByTestId('look').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
  await page.waitForTimeout(700);
  await expect(page.getByTestId('tip')).toHaveText('Look: take the phone and show your hand, to act.');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
  await expect(page.getByTestId('tip')).toHaveCount(0);
  await expect(page.getByTestId('handoff')).toBeVisible(); // Look was not pressed
  await page.getByTestId('look').tap(); // a tap still presses it
  await expect(page.getByTestId('keep')).toBeVisible();
});

/** Holds a finger on a locator's left strip for `ms`, then lifts. */
async function longPress(page: Page, l: ReturnType<Page['locator']>, ms = 700) {
  const b = (await l.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 10, y: b.y + b.height / 2 }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
}

test('a long press on any card opens its full view; the menu opens the log and its ✕ closes it', async ({ page }) => {
  await toLawrencesTurn(page);
  // in hand: the view opens, and nothing is cast or played
  const hand = await page.locator('.hand .card').count();
  await longPress(page, page.locator('.hand .card').first());
  await expect(page.getByTestId('card-view')).toBeVisible();
  await page.getByTestId('close-view').tap();
  await expect(page.locator('.hand .card')).toHaveCount(hand);
  // a land in play, on the lands strip
  await longPress(page, page.getByTestId('handcard-Mountain').first());
  await page.getByTestId('action-play').tap();
  await longPress(page, page.getByTestId('lands-p1').locator('.chip').first());
  await expect(page.getByTestId('full-img')).toHaveAttribute('alt', 'Mountain');
  await page.getByTestId('close-view').tap();
  // the log: opened from the menu, closed by its ✕ or the menu
  await page.getByTestId('menu').tap();
  await page.getByTestId('log-button').tap();
  await expect(page.getByTestId('log')).toContainText('Player 1 plays Mountain');
  await page.getByTestId('close-log').tap();
  await expect(page.getByTestId('log')).toHaveCount(0);
});

test('the full view: the picture stays put while a finger swipes it; upright, scrolling the text up shrinks the picture, which stays on top', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await toLawrencesTurn(page);
  await longPress(page, page.locator('.hand .card').first());
  const img = page.getByTestId('full-img');
  const before = (await img.boundingBox())!;
  // Mid-swipe, the picture hasn't moved.
  const cdp = await page.context().newCDPSession(page);
  const x = before.x + before.width / 2, y = before.y + before.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 40, y }] });
  await page.waitForTimeout(50);
  expect((await img.boundingBox())!.x).toBeCloseTo(before.x, 0);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // Scrolling the text up takes room from the picture, which stays at the top.
  await page.locator('.full-inner').evaluate((el) => { el.scrollTop = 200; el.dispatchEvent(new Event('scroll')); });
  await page.screenshot({ path: 'test-results/full-view-scrolled.png' });
  const after = (await img.boundingBox())!;
  expect(after.height).toBeLessThan(before.height - 100);
  expect(after.y).toBeLessThanOrEqual(before.y + 1);
  await page.locator('.full-inner').evaluate((el) => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
  expect((await img.boundingBox())!.height).toBeCloseTo(before.height, 0);
});

test("scrolling past the end of the full view's text never moves the board: the page itself can't scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await toLawrencesTurn(page);
  await longPress(page, page.locator('.hand .card').first());
  const inner = page.locator('.full-inner');
  const box = (await inner.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 60);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 400);
  await page.getByTestId('close-view').tap();
  const page_ = await page.evaluate(() => ({ y: scrollY, room: document.scrollingElement!.scrollHeight - innerHeight, top: document.querySelector('.game')!.getBoundingClientRect().top }));
  expect(page_).toEqual({ y: 0, room: 0, top: 0 });
});

test("the full view chooses a card the question asks for: it stays open for the next pick, and Done waits on the board", async ({ page }) => {
  await page.goto('./?seed=7');
  await page.evaluate(() => localStorage.clear());
  await page.goto('./?seed=7');
  await page.getByTestId('new-game').tap();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).tap();
  await page.getByTestId('tab-p2').tap();
  for (const id of ['bb-waterbending', 'bb-allies', 'bb-spells']) await page.getByTestId(`packet-p2-${id}`).tap();
  await page.getByTestId('start').tap();
  await page.getByTestId('play-first').tap();
  await page.getByTestId('look').tap();
  for (let k = 0; k < 2; k++) { // two mulligans: two cards to the bottom
    await page.getByTestId('mulligan').tap();
    if (await page.getByTestId('look').isVisible()) await page.getByTestId('look').tap();
  }
  await page.getByTestId('keep').tap();
  if (await page.getByTestId('look').isVisible()) await page.getByTestId('look').tap();
  await expect(page.getByTestId('done')).toBeDisabled();
  const names = await page.locator('.hand .card img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).alt));
  await longPress(page, page.locator('.hand .card').first());
  const choose = page.getByTestId('action-choose');
  await expect(choose).toHaveText('Put on the bottom');
  await choose.tap();
  await expect(choose).toHaveText('✓ Put on the bottom'); // chosen, and the view stays open
  await choose.tap();
  await expect(choose).toHaveText('Put on the bottom'); // a second tap unchooses, as on the board
  await choose.tap();
  await swipe(page, -120, 0);
  await expect(page.getByTestId('full-img')).toHaveAttribute('alt', names[1]!);
  await page.getByTestId('action-choose').tap();
  await expect(page.getByTestId('action-choose')).toHaveText('✓ Put on the bottom');
  await page.getByTestId('close-view').tap();
  await expect(page.locator('.hand .card.picked')).toHaveCount(2);
  await page.getByTestId('done').tap();
  await expect(page.getByTestId('done')).toHaveCount(0); // answered
});

test('a choice the board takes at once closes the full view: the target, then the sacrifice, of Deadly Precision', async ({ page }) => {
  // Lawrence's game (e2e/airbended-game.json): turn 12, his main phase, Deadly Precision in hand.
  const saved = JSON.parse(readFileSync(new URL('./airbended-game.json', import.meta.url), 'utf8')) as object;
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.airbended', JSON.stringify({ build: 'test', ...game }));
  }, saved);
  await page.goto('./#game=airbended');
  await longPress(page, page.getByTestId('handcard-Deadly Precision'));
  await page.getByTestId('action-cast').tap();
  await page.getByTestId('cost-1').tap(); // sacrifice an artifact or creature
  await longPress(page, page.getByTestId("perm-Jeong Jeong's Deserters"));
  await expect(page.getByTestId('action-choose')).toHaveText('Target');
  await page.getByTestId('action-choose').tap();
  await expect(page.getByTestId('card-view')).toHaveCount(0);
  await longPress(page, page.getByTestId('perm-Callous Inspector'));
  await expect(page.getByTestId('action-choose')).toHaveText('Sacrifice');
  await page.getByTestId('action-choose').tap();
  await expect(page.getByTestId('card-view')).toHaveCount(0);
  await expect(page.getByTestId('perm-Callous Inspector')).toHaveCount(0); // sacrificed: the spell was cast
});
