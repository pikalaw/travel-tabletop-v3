/**
 * The pile sheets (PRD, "The pile icons", "The pile sheets"): from Lawrence's second game against
 * Claude, turn 12, with his Zhao airbended in exile, which he didn't know he could recast.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { hold } from './play';

const saved = JSON.parse(readFileSync(new URL('./airbended-game.json', import.meta.url), 'utf8')) as { spec: { id: string } };

test.use({ viewport: { width: 390, height: 844 } });

test('an airbended card: the Exile icon says cast; its sheet draws the battlefield\'s tiles, a tap says how, and the full view says why and casts', async ({ page }) => {
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.airbended', JSON.stringify({ build: 'test', ...game }));
  }, saved);
  await page.goto('./#game=airbended');
  await expect(page.getByTestId('exile-p1')).toContainText('· cast');
  await page.getByTestId('exile-p1').click();
  await expect(page.locator('.sheet.tall')).toBeVisible();
  // The same tiles as the battlefield, glowing when they can be cast now.
  const zhao = page.getByTestId('pile-Zhao, Ruthless Admiral');
  await expect(zhao).toHaveClass(/\bcard\b/);
  await expect(zhao).toHaveClass(/\bglow\b/);
  // A tap says how, as a tap on a card in hand does: it never casts.
  await zhao.click();
  await expect(page.getByTestId('toast')).toHaveText('Hold Zhao, Ruthless Admiral to see it and cast it.');
  // The note shows over the sheet, not under it.
  const toast = (await page.getByTestId('toast').boundingBox())!;
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('[data-testid=toast]') !== null, [toast.x + toast.width / 2, toast.y + toast.height / 2])).toBe(true);
  await expect(page.getByTestId('card-view')).toHaveCount(0);
  // A long press opens the full view: the link says why and for how much, and Cast casts it.
  await hold(page, zhao);
  await expect(page.getByTestId('card-view')).toBeVisible();
  // The cost as a dot (PRD, "Mana as dots"): a grey 2, not "{2}".
  await expect(page.getByTestId('pile-link')).toHaveText('Airbended: Lawrence may cast it for 2');
  await expect(page.getByTestId('pile-link').locator('.mdot.generic')).toHaveText('2');
  await page.screenshot({ path: 'test-results/pile-full-view.png' });
  // For {2}, nothing to choose, so it goes straight on the stack and resolves.
  await page.getByTestId('action-cast').click();
  await expect(page.locator('.sheet.tall')).toHaveCount(0);
  await expect(page.locator('.prompt')).toContainText('Zhao, Ruthless Admiral resolves');
  await expect(page.getByTestId('exile-p1')).not.toContainText('· cast');
});

test('the graveyard sheet: identical cards heap, the tiles wrap, and nothing scrolls sideways', async ({ page }) => {
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.airbended', JSON.stringify({ build: 'test', ...game }));
  }, saved);
  await page.goto('./#game=airbended');
  for (const p of ['p1', 'p2']) {
    await page.getByTestId(`grave-${p}`).click();
    const list = page.getByTestId('pile-list');
    await expect(list).toBeVisible();
    const box = await list.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(box.scroll, 'no sideways scroll').toBeLessThanOrEqual(box.client + 1);
    // Each name appears once: copies are one heap with a count.
    const names = await list.locator('.card img').evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).alt));
    expect(new Set(names).size).toBe(names.length);
    await page.screenshot({ path: `test-results/pile-graveyard-${p}.png` });
    await page.getByTestId('close-sheet').click();
  }
});

const search = JSON.parse(readFileSync(new URL('./library-pick-game.json', import.meta.url), 'utf8')) as { spec: { id: string }; player: string };

test("a library search: the prompt lists the battlefield's tiles in heaps; a tap picks or says why, a long press reads, swiping only through the listed cards", async ({ page }) => {
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.game.library-pick', JSON.stringify({ build: 'test', ...game }));
  }, search);
  await page.goto('./#game=library-pick');
  await page.getByTestId('look').click();
  const list = page.getByTestId('card-list');
  await expect(list).toBeVisible();
  // Eleven library cards of three kinds: copies heap, with a count.
  const tiles = list.locator('.card');
  expect(await tiles.count()).toBeLessThan(11);
  await expect(list.getByTestId('heap-count').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/library-pick.png' });
  // A tap on a card that can't be picked says why, and picks nothing.
  const dim = list.locator('.card:not(.pickable)').first();
  if (await dim.count()) {
    await dim.click();
    await expect(page.getByTestId('toast')).toContainText("can't be chosen now");
  }
  // A tap on one that can be picked picks it.
  await list.locator('.card.pickable').first().click();
  await expect(list.locator('.card.picked')).toHaveCount(1);
  // A long press opens it; a sideways swipe steps through the eleven listed cards, not the rest of the library.
  await hold(page, list.locator('.card').first());
  await expect(page.getByTestId('card-view')).toBeVisible();
  await expect(page.locator('.nav-hint')).toContainText('of 11');
});

const asked = JSON.parse(readFileSync(new URL('./airbended-question-game.json', import.meta.url), 'utf8')) as { spec: { id: string } };

test("while a question is open, the full view shows Cast greyed with the reason; answered, the engine's own reason", async ({ page }) => {
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.airbended-question', JSON.stringify({ build: 'test', ...game }));
  }, asked);
  await page.goto('./#game=airbended-question');
  await expect(page.getByTestId('attack')).toBeVisible(); // Lawrence declares attackers
  await page.getByTestId('exile-p1').click();
  await hold(page, page.getByTestId('pile-Zhao, Ruthless Admiral'));
  const cast = page.getByTestId('action-cast');
  await expect(cast).toBeDisabled();
  await expect(cast).toContainText('Answer first: declare attackers');
  await page.screenshot({ path: 'test-results/pile-cast-greyed.png' });
  // Answered (no attack), Lawrence has priority again: Cast says what the engine says now (here his mana is spent).
  await page.getByTestId('close-view').click();
  await page.getByTestId('close-sheet').click();
  await page.getByTestId('attack').click();
  for (let i = 0; i < 40 && !(await page.getByTestId('pass').isVisible()); i++) {
    if (await page.getByTestId('beat').isVisible()) await page.getByTestId((await page.getByTestId('beat-end').isVisible()) ? 'beat-end' : 'beat-next').click();
    await page.waitForTimeout(250);
  }
  await page.getByTestId('exile-p1').click();
  await hold(page, page.getByTestId('pile-Zhao, Ruthless Admiral'));
  await expect(page.getByTestId('action-cast')).not.toContainText('Answer first');
  await expect(page.getByTestId('action-cast')).toContainText('Not enough mana');
});

/** Opens a fixture game cut from a real one, Lawrence (p1) to act, his hand looked at. */
async function openFixture(page: Page, name: string) {
  const game = JSON.parse(readFileSync(new URL(`./${name}-game.json`, import.meta.url), 'utf8')) as object;
  await page.goto('./');
  await page.evaluate(([id, g]) => { localStorage.clear(); localStorage.setItem(`tt3.game.${id}`, JSON.stringify({ build: 'test', ...(g as object) })); }, [name, game] as const);
  await page.goto(`./#game=${name}`);
  await page.getByTestId('look').click();
}

test("Koh's card view says whose abilities it has and lists them; with nothing exiled with it, its Pay 1 life says it would choose nothing", async ({ page }) => {
  // Turn 12: Koh exiled the Fire Navy Trebuchet and chose it.
  await openFixture(page, 'koh-borrowed');
  await hold(page, page.locator('[data-testid$="-Koh, the Face Stealer"]').first());
  const view = page.getByTestId('card-view');
  await expect(view.getByTestId('gained')).toContainText('Has the abilities of Fire Navy Trebuchet');
  await expect(view.getByTestId('gained')).toContainText('Whenever you attack');
  await expect(view.getByTestId('action-note')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/koh-borrowed.png' });
  // Turn 16: Koh came back; this one has nothing exiled with it.
  await openFixture(page, 'koh-empty');
  await hold(page, page.locator('[data-testid$="-Koh, the Face Stealer"]').first());
  await expect(view.getByTestId('gained')).toHaveCount(0);
  await expect(view.getByTestId('action-note')).toContainText('Nothing is exiled with it yet');
  await expect(view.getByTestId('action-activate').filter({ hasText: 'Pay 1 life' })).toBeEnabled();
  await page.screenshot({ path: 'test-results/koh-empty.png' });
});

test("a prompt too tall for its panel keeps its buttons in view (Tale of Momo's two card rows on a phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.game.library-pick', JSON.stringify({ build: 'test', ...game }));
  }, search);
  await page.goto('./#game=library-pick');
  await page.getByTestId('look').click();
  const prompt = page.locator('.prompt').filter({ has: page.getByTestId('card-list') });
  // The cards make the prompt scroll at this height.
  expect(await prompt.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  // Unscrolled, the Done button shows inside the prompt (not clipped below it) and is what a tap there hits.
  const shown = await prompt.evaluate((el) => {
    const done = el.querySelector('[data-testid=done]')!.getBoundingClientRect(), box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(done.left + done.width / 2, done.top + done.height / 2);
    return done.bottom <= box.bottom + 1 && done.top >= box.top && hit?.closest('[data-testid=done]') !== null;
  });
  expect(shown).toBe(true);
  await page.getByTestId('card-list').locator('.card.pickable').first().click();
  await page.getByTestId('done').click();
  await expect(page.getByTestId('card-list')).toHaveCount(0);
});

test("a player's experience counters show on their stats bar, and in the full view of a card that counts them", async ({ page }) => {
  // Turn 10 of a real game: Lawrence has 1 experience counter, from Toph, Earthbending Master's landfall.
  await openFixture(page, 'experience');
  await expect(page.getByTestId('counters-p1-experience')).toHaveText('★ 1');
  // It sits in the bar, after the name and clear of it (its class once collided with card counter badges).
  const name = await page.locator('.stats .name.p1').first().boundingBox();
  const chip = await page.getByTestId('counters-p1-experience').boundingBox();
  expect(chip!.x, 'the chip starts after the name ends').toBeGreaterThanOrEqual(name!.x + name!.width);
  expect(Math.abs(chip!.y + chip!.height / 2 - (name!.y + name!.height / 2)), 'on the same line').toBeLessThan(8);
  await expect(page.getByTestId('counters-p2-experience')).toHaveCount(0);
  await hold(page, page.locator('[data-testid$="-Toph, Earthbending Master"]').first());
  await expect(page.getByTestId('card-view').getByTestId('player-counters')).toHaveText('Lawrence has 1 experience counter');
  await page.screenshot({ path: 'test-results/experience.png' });
});
