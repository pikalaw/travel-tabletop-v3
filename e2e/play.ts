/** Shared browser-test steps: start a game through the setup screen, and tap through it at random. */
import { expect, type Page } from '@playwright/test';

/** A long press (only it opens a card's full view): pointer down on the card's left strip, held, then up. */
export async function hold(page: Page, l: ReturnType<Page['locator']>) {
  const b = (await l.boundingBox())!;
  await page.mouse.move(b.x + 8, b.y + Math.min(30, b.height / 2));
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
}

/**
 * Where to tap a card: its left strip, the part a fanned hand leaves showing; or, on the field,
 * its centre, the only point a tapped (turned) card is sure to cover.
 */
export async function tapPoint(l: ReturnType<Page['locator']>) {
  const b = (await l.boundingBox())!;
  const onField = await l.evaluate((e) => !!e.closest('.field'));
  return onField ? { x: b.width / 2, y: b.height / 2 } : { x: 8, y: Math.min(30, b.height / 2) };
}

export async function newGame(page: Page, seed: number, p1: string[], p2: string[]) {
  await page.goto(`./?seed=${seed}`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`./?seed=${seed}`);
  await page.getByTestId('new-game').click();
  await page.getByTestId('name-p1').fill('Lawrence');
  for (const id of p1) await page.getByTestId(`packet-p1-${id}`).click();
  await page.getByTestId('tab-p2').click();
  await page.getByTestId('name-p2').fill('Claire');
  for (const id of p2) await page.getByTestId(`packet-p2-${id}`).click();
  await page.getByTestId('start').click();
  await page.getByTestId('play-first').click();
}

/**
 * Taps through `steps` screens at random; fails on a page error or a hand shown during a hand-off.
 * An `eager` player always looks rather than passing from the bar, and usually plays what it can.
 */
export async function playRandomly(page: Page, seed: number, steps: number, eager = false, alone = false) {
  let r = seed;
  const rnd = (n: number) => { r = (r * 1103515245 + 12345) % 2147483648; return r % n; };
  const vis = (id: string) => page.getByTestId(id).first().isVisible();
  const enabled = async (id: string) => (await vis(id)) && page.getByTestId(id).first().isEnabled();
  // Overlapped hand cards show only their left strip: tap there, as a player would.
  const any = async (sel: string) => {
    const l = page.locator(sel);
    const n = await l.count();
    if (!n) return false;
    const el = l.nth(rnd(n));
    await ((await el.evaluate((e) => e.classList.contains('card'))) ? el.click({ position: await tapPoint(el) }) : el.click());
    return true;
  };
  let stuck = 0;
  for (let i = 0; i < steps; i++) {
    if (await vis('home')) return;
    if (await vis('beat')) {
      // While playback shows what happened, the prompt asks nothing; a tap on the board shows the next step, and opens nothing.
      if (await vis('playback-prompt')) await expect(page.locator('.prompt button')).toHaveCount(0);
      // In landscape, the chat box (against Claude) stays above the band, never under it.
      const chatBox = page.locator('.side .chat-box'), band = page.locator('.side .band');
      if (await chatBox.isVisible() && await band.isVisible()) {
        const [c, b] = await Promise.all([chatBox.boundingBox(), band.boundingBox()]);
        if (c && b) expect(c.y + c.height, 'the chat box ends above the band').toBeLessThanOrEqual(b.y + 1);
        const foot = await page.locator('.side .foot').boundingBox();
        if (foot) expect(foot.y + foot.height, 'the footer stays on screen').toBeLessThanOrEqual(page.viewportSize()!.height + 1);
      }
      // A life change shows inside its stats bar, which clips anything above or below it.
      for (const p of ['p1', 'p2'] as const) {
        const tag = page.getByTestId(`life-pulse-${p}`);
        if (!(await tag.isVisible())) continue;
        const [t, bar] = await Promise.all([tag.boundingBox(), page.getByTestId(`stats-${p}`).boundingBox()]);
        if (t && bar) expect(t.y >= bar.y - 1 && t.y + t.height <= bar.y + bar.height + 1, `the life change for ${p} sits inside its stats bar`).toBe(true);
      }
      // A playback is shared: the footer is neither player's. With two people both hands are blinded and
      // it faces the player whose turn it is; with one (against Claude) nobody else watches, so the
      // person's hand stays shown and the board faces them (principle 2).
      await expect(page.getByTestId('shared-foot')).toBeVisible();
      const game = page.locator('.game');
      const [facing, turn] = await game.evaluate((el) => [(el as HTMLElement).dataset.facing, (el as HTMLElement).dataset.turn]); // one read: a beat can move on between two
      if (alone) expect(facing, 'against Claude the board faces the person').toBe('p1');
      else {
        await expect(page.locator('.hand:not(.folded)'), 'no hand shows during a playback').toHaveCount(0);
        if (await vis('beat')) expect(facing, 'a playback faces the turn').toBe(turn);
      }
      // ✕ is offered only where » isn't: every step is seen, one at a time or played out.
      if (await vis('beat-auto')) await expect(page.getByTestId('beat-end')).toHaveCount(0);
      const card = page.locator('.field .card').first();
      if (rnd(2) && (await card.count())) {
        const last = await vis('beat-end');
        await card.click({ position: await tapPoint(card) });
        await expect(page.getByTestId('card-view'), 'a tap never opens the full view').toHaveCount(0);
        if (!last) await expect(page.getByTestId('beat'), 'before the last step, a tap shows the next one').toBeVisible();
      } else await page.getByTestId(await vis('beat-end') ? 'beat-end' : 'beat-next').click(); // the next step, or the end
      continue;
    }
    if (await vis('thinking')) { await page.waitForTimeout(150); continue; } // Claude's turn: nothing for the person to tap
    if (await vis('handoff')) {
      await expect(page.locator('.hand:not(.folded)'), 'no hand shows during a hand-off').toHaveCount(0);
      await expect(page.locator('.prompt'), 'no prompt shows during a hand-off').toHaveCount(0);
      if (!eager && (await vis('bar-pass')) && rnd(3) > 0) await page.getByTestId('bar-pass').click(); else await page.getByTestId('look').click();
      continue;
    }
    if (await vis('card-view')) { await page.getByTestId('close-view').click(); continue; }
    if (await vis('close-sheet')) { await page.getByTestId('close-sheet').click(); continue; }
    if (await vis('keep')) { await page.getByTestId('keep').click(); continue; }
    if (await vis('confirm')) { await page.getByTestId('confirm').click(); if (await vis('cancel')) await page.getByTestId('cancel').click(); continue; }
    if (await vis('accept-order')) { await page.getByTestId('accept-order').click(); continue; }
    if (await vis('keep-legend')) {
      if (!(await enabled('keep-legend'))) await page.locator('.field .card.pickable').first().click();
      await page.getByTestId('keep-legend').click();
      continue;
    }
    if (await vis('x-done')) { await page.getByTestId('x-done').click(); continue; }
    if (await any('.prompt .pipbtn')) continue;
    if (await any('[data-testid^=mode-]:enabled')) continue;
    if (await any('[data-testid^=cost-]:enabled')) continue;
    if (await any('[data-testid^=option-]')) { if (await vis('done')) await page.getByTestId('done').click(); continue; } // one option, or modes then Done
    if (await vis('cast-nothing')) { await page.getByTestId('cast-nothing').click(); continue; }
    if (await any('[data-testid^=more-]:enabled')) continue; // distribute counters, one at a time
    if (await any('.prompt .chipbtn')) { if (await vis('targets-done')) await page.getByTestId('targets-done').click(); continue; }
    if (await vis('targets-done')) { await page.getByTestId('targets-done').click(); continue; } // "up to": none to choose
    if (await vis('no-target')) { await page.getByTestId('no-target').click(); continue; } // a trigger's "up to one": none
    if (await vis('yes')) {
      if ((await enabled('yes')) && rnd(2)) await page.getByTestId('yes').click();
      else if (!(await enabled('yes')) && (await page.locator('.prompt .cardlist .card.pickable').count()) && rnd(2)) await page.locator('.prompt .cardlist .card.pickable').first().click();
      else await page.getByTestId('no').click();
      continue;
    }
    if (await vis('attack')) {
      const c = page.locator('.field .card.pickable');
      const n = await c.count();
      for (let k = 0; k < n; k++) if (rnd(2)) await c.nth(k).click();
      await page.getByTestId('attack').click();
      continue;
    }
    if (await vis('block')) {
      if (rnd(2) && (await any('.half.me .field .card.pickable'))) await any('.half.opp .field .card.pickable');
      await page.getByTestId('block').click();
      continue;
    }
    if (await vis('done')) {
      if (await enabled('done')) { await page.getByTestId('done').click(); continue; }
      if (await any('.hand .card.pickable:not(.picked), .prompt .cardlist .card.pickable:not(.picked)')) continue;
      throw new Error(`step ${i}: stuck on Done`);
    }
    if (await vis('pass')) {
      const can = page.locator('.hand .card.can, .field .card.glow');
      if ((eager ? rnd(4) : rnd(3)) && (await can.count())) {
        await hold(page, can.nth(rnd(await can.count())));
        if (!(await vis('card-view'))) continue;
        if (!(await any('[data-testid^=action-]:enabled'))) await page.getByTestId('close-view').click();
        continue;
      }
      await page.getByTestId('pass').click();
      continue;
    }
    // Between two screens (a cast going out, a hand-off coming in) there may be nothing to tap yet.
    if (stuck++ < 25) { await page.waitForTimeout(200); continue; } // a budget over the whole run
    throw new Error(`step ${i}: nothing to tap: ${await page.locator('body').innerText()}`);
  }
}
