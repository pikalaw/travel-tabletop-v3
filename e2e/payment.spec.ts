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

type Cast = { kind: string; payment?: string[] };
/** The casts in the saved game, in order. */
const casts = (page: Page) => page.evaluate(() => {
  const g = JSON.parse(localStorage.getItem('tt3.game.airbended')!) as { choices: { choice: Cast }[] };
  return g.choices.map((c) => c.choice).filter((c) => c.kind === 'cast');
});
/** The last cast in the saved game: what it paid with. */
const lastCast = async (page: Page) => (await casts(page)).at(-1) ?? null;

/**
 * Lifts a card from the hand: down, then at once one move of 16px up, still on the card (the hand
 * hears moves over it until it captures the pointer), past both the long press's 10px and the
 * lift's 14px, so no timer can fire between; then on up and out of the hand.
 */
async function lift(page: Page, card: { x: number; y: number; width: number }) {
  // Under heavy load the browser can take longer than the long press's 450ms between the down and
  // the first move, which the app rightly reads as a long press; then put the card down and lift again.
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.mouse.move(card.x + card.width / 2, card.y + 30);
    await page.mouse.down();
    await page.mouse.move(card.x + card.width / 2, card.y + 14);
    await page.mouse.move(card.x + card.width / 2, card.y - 40, { steps: 4 });
    if (await page.locator('.lands.dragging').count()) return;
    await page.mouse.up();
    if (await page.getByTestId('card-view').isVisible()) await page.getByTestId('close-view').click();
  }
  throw new Error('the card never lifted');
}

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
  const before = (await casts(page)).length;
  await lift(page, (await page.getByTestId('handcard-Boar-q-pine').boundingBox())!);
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
  expect((await casts(page)).length).toBe(before);
});

test('a plain drop still casts at once, with the lit lands', async ({ page }) => {
  await open(page);
  const before = (await casts(page)).length;
  const field = (await page.locator('.half.me .field').first().boundingBox())!;
  await lift(page, (await page.getByTestId('handcard-Boar-q-pine').boundingBox())!);
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('payment')).toHaveCount(0);
  // What lasts, not the passing "resolves" note: it was cast, with no lands chosen, and is on the battlefield.
  await expect.poll(async () => (await casts(page)).length, { timeout: 15_000 }).toBe(before + 1);
  expect((await lastCast(page))?.payment).toBeUndefined();
  await expect(page.getByTestId('perm-Boar-q-pine')).toBeVisible({ timeout: 15_000 });
});

/** Lawrence's game of Dec 2, cut at turn 11 (e2e/cycle-*-game.json): his earthbent Forest, with Path to Redemption on it, among plain Forests. */
async function openCut(page: Page, id: string) {
  const game = JSON.parse(readFileSync(new URL(`./${id}-game.json`, import.meta.url), 'utf8')) as object;
  await page.goto('./');
  await page.evaluate(([key, g]) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem(key as string, JSON.stringify({ build: 'test', ...(g as object) }));
  }, [`tt3.game.${id}`, game]);
  await page.goto(`./#game=${id}`);
}

test('a land that has become more has a row of its own in the payment panel, saying what it has become', async ({ page }) => {
  await openCut(page, 'cycle-payment');
  await hold(page, page.getByTestId('handcard-Cycle of Renewal'));
  await page.getByTestId('action-castChoosing').click();
  const panel = page.getByTestId('payment');
  await expect(panel).toBeVisible();
  const rows = panel.locator('.pay-row');
  // At that moment a 3/3 (its fourth counter comes later in the turn).
  const earthbent = rows.filter({ hasText: 'Forest · 3/3 creature · Path to Redemption' });
  await expect(earthbent).toHaveCount(1);
  await expect(earthbent.locator('.mdot.ring')).toHaveCount(1);
  // The plain Forests share a row without it.
  await expect(rows.filter({ has: page.locator('.name', { hasText: /^Forest$/ }) })).toHaveCount(1);
  await page.screenshot({ path: 'test-results/payment-earthbent-row.png' });
});

test('"Sacrifice a land": the earthbent Forest is its own tile, never heaped with the plain Forests', async ({ page }) => {
  await openCut(page, 'cycle-sacrifice');
  const list = page.getByTestId('card-list');
  await expect(list).toBeVisible();
  const forests = list.getByTestId('list-Forest');
  await expect(forests).toHaveCount(2); // the earthbent one alone, the plain ones in a heap
  await expect(forests.filter({ has: page.getByTestId('heap-count') })).toContainText('3');
  await expect(forests.filter({ hasNot: page.getByTestId('heap-count') }).locator('.pt')).toHaveText('4/4');
  await page.screenshot({ path: 'test-results/sacrifice-a-land.png' });
});

test("a trigger's target list names an earthbent land with what it has become", async ({ page }) => {
  // Lawrence's game of Dec 3 (turn 49), turn 14: his trigger earthbends, with a Forest already earthbent.
  const game = JSON.parse(readFileSync(new URL('./earthbent-trigger-game.json', import.meta.url), 'utf8')) as object;
  await page.goto('./');
  await page.evaluate((g) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.earthbent', JSON.stringify({ build: 'test', ...g }));
  }, game);
  await page.goto('./#game=earthbent');
  if (await page.getByTestId('look').isVisible()) await page.getByTestId('look').click();
  const chips = page.locator('.prompt .chipbtn');
  await expect(chips.filter({ hasText: /^Forest · \d+\/\d+ creature$/ })).toHaveCount(1);
  await expect(chips.filter({ hasText: /^Forest$/ }).first()).toBeVisible();
  // Whether each is tapped: a plain Forest shows its pip, as on the lands strip; the earthbent one is a creature, with no pip.
  for (const chip of await chips.filter({ hasText: /^Forest$/ }).all()) await expect(chip.locator('.pip.G')).toHaveCount(1);
  await expect(chips.filter({ hasText: /creature$/ }).locator('.pip')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/target-chips-tapped.png' });
});

test('a trigger that targets "up to two" takes two, or one and Done', async ({ page }) => {
  // A random game (scripts/trigger-targets-game.ts) stopped at Earth Kingdom Soldier's trigger.
  const game = JSON.parse(readFileSync(new URL('./trigger-targets-game.json', import.meta.url), 'utf8')) as { choices: unknown[] };
  const open = async () => {
    await page.goto('./');
    await page.evaluate((g) => { localStorage.clear(); localStorage.setItem('tt3.game.trigger-targets', JSON.stringify({ build: 'test', ...g })); }, game);
    await page.goto('./#game=trigger-targets');
    if (await page.getByTestId('look').isVisible()) await page.getByTestId('look').click();
    await expect(page.locator('.prompt')).toContainText('Choose up to 2 targets (0/2)');
  };
  const answer = async () => {
    await page.waitForFunction((n) => (JSON.parse(localStorage.getItem('tt3.game.trigger-targets')!) as { choices: unknown[] }).choices.length > n, game.choices.length);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tt3.game.trigger-targets')!) as { choices: { choice: { kind: string; targets?: string[][] } }[] });
    return saved.choices[game.choices.length]!.choice;
  };
  const chips = page.locator('.prompt .chipbtn');

  await open();
  await expect(page.getByTestId('no-target')).toBeVisible(); // up to: none is an answer too
  await chips.nth(0).click();
  await expect(page.locator('.prompt')).toContainText('(1/2)');
  await expect(page.getByTestId('targets-done')).toBeVisible();
  await chips.nth(1).click(); // the second ends the slot
  expect((await answer()).targets?.[0]).toHaveLength(2);

  await open();
  await chips.nth(0).click();
  await page.getByTestId('targets-done').click();
  expect((await answer()).targets?.[0]).toHaveLength(1);
});
