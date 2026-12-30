/**
 * Whole games through the screen (M3's gate): two players share one phone, and no hand is ever
 * drawn for the wrong person. A scripted player taps through real Beginner Box decks at random:
 * casting, attacking, blocking, answering every prompt, passing from the hand-off bar or looking.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { hold, newGame, playRandomly, tapPoint } from './play';


test('a hand-off shows the public board, and Look shows only the acting hand', async ({ page }) => {
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  await expect(page.getByTestId('handoff')).toContainText('Lawrence to act');
  await expect(page.locator('.hand:not(.folded)')).toHaveCount(0);
  await page.getByTestId('look').click();
  await expect(page.locator('.hand .card')).toHaveCount(7);
  await page.getByTestId('keep').click();
  await expect(page.getByTestId('handoff')).toContainText('Claire to act');
  await expect(page.locator('.hand:not(.folded)')).toHaveCount(0);
});

test('a land is played; a reload returns to the game, blinded; Back goes home', async ({ page }) => {
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click();
  await hold(page, page.getByTestId('handcard-Mountain').first());
  await page.getByTestId('action-play').click();
  await expect(page.getByTestId('lands-p1')).toContainText('Mountain');
  // The address names the game: a reload comes straight back to it, blinded.
  expect(page.url()).toMatch(/#game=\w+$/);
  await page.reload();
  await expect(page.getByTestId('handoff')).toBeVisible();
  await expect(page.getByTestId('lands-p1')).toContainText('Mountain');
  // Back goes home, where its line under games in progress returns to it; an address naming a game not saved here says so.
  await page.goBack();
  await expect(page.getByTestId('ongoing')).toContainText('Lawrence vs Claire');
  await page.getByTestId('ongoing').getByRole('button', { name: /^Resume/ }).click();
  await expect(page.getByTestId('handoff')).toBeVisible();
  await page.goto('./#game=nosuchgame');
  await page.reload();
  await expect(page.getByTestId('missing-game')).toBeVisible();
});

test("a long press on a game's row downloads it as saved, without opening it", async ({ page }) => {
  // A saved game, as one that breaks on opening would be: the home screen lists it without replaying it.
  const game = JSON.parse(readFileSync(new URL('./damage-split-game.json', import.meta.url), 'utf8')) as { spec: object; choices: unknown[] };
  await page.goto('./');
  await page.evaluate((g) => {
    localStorage.clear();
    localStorage.setItem('tt3.game.damage-split', JSON.stringify({ build: 'test', ...g }));
    localStorage.setItem('tt3.games', JSON.stringify([{ id: 'damage-split', title: 'Lawrence vs Claire', names: { p1: 'Lawrence', p2: 'Claire' }, updatedAt: Date.now(), turn: 11 }]));
  }, game);
  await page.reload();
  const row = page.getByTestId('open-damage-split');
  const download = page.waitForEvent('download');
  await hold(page, row);
  const file = await download;
  expect(file.suggestedFilename()).toBe('Lawrence-vs-Claire-turn-11-saved.json');
  const saved = JSON.parse(readFileSync((await file.path())!, 'utf8')) as { spec: object; choices: unknown[]; turn: number };
  expect(saved.choices).toHaveLength(game.choices.length);
  expect(saved.spec).toEqual(game.spec);
  expect(saved.turn).toBe(11);
  // The hold didn't open it; a tap does.
  await expect(page.getByTestId('ongoing')).toBeVisible();
  expect(page.url()).not.toContain('#game=');
});

test('a player resigns from the menu, and the other wins; a banner announces it, once', async ({ page }) => {
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click();
  await page.getByTestId('menu').click();
  await page.getByTestId('resign').click();
  await page.getByTestId('confirm-resign').click();
  await expect(page.locator('.foot')).toContainText('Claire wins');
  await expect(page.locator('.foot')).toContainText('Lawrence resigns');
  // The game-over banner sweeps in, in the winner's colour, and fades by itself.
  await expect(page.getByTestId('end-flash')).toContainText('Claire wins');
  await expect(page.getByTestId('end-flash')).toContainText('Lawrence resigns');
  await expect(page.getByTestId('end-flash')).toHaveClass(/p2/);
  await expect(page.getByTestId('end-flash')).toHaveCount(0, { timeout: 5000 });
  // Reopened from the home screen, the finished game shows its result, with no banner.
  await page.getByTestId('home').click();
  await page.locator('[data-testid^="open-"]').first().click();
  await expect(page.locator('.foot')).toContainText('Claire wins');
  await page.waitForTimeout(500);
  await expect(page.getByTestId('end-flash')).toHaveCount(0);
});

const BEGINNER_BOX = ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial', 'bb-waterbending', 'bb-allies', 'bb-spells', 'bb-earthbending', 'bb-counters', 'bb-big-creatures', 'bb-aang-tutorial'];
const JUMPSTART_EARTH = ['js-reinforced-1', 'js-earthbending-1', 'js-toph', 'js-at-the-zoo', 'js-earth-kingdom-1', 'js-reinforced-2', 'js-earth-kingdom-2'];
const JUMPSTART_WATER = ['js-katara', 'js-adept-2', 'js-adaptive', 'js-soaring-1', 'js-kyoshi', 'js-earth-rumble-1', 'js-earth-rumble-2'];
const JUMPSTART_LESSONS = ['js-lessons-1', 'js-spirit', 'js-wise-1', 'js-librarian', 'js-learning-2', 'js-soaring-2', 'js-adept-1'];
const JUMPSTART_FOOD = ['js-cabbages', 'js-bumi', 'js-siege-engines', 'js-ozai', 'js-relentless-1', 'js-bad-advice', 'js-learning-1'];
const JUMPSTART_HUNT = ['js-azula', 'js-bounty-hunter-1', 'js-hunting-1', 'js-alliance-1', 'js-hei-bai-2', 'js-bounty-hunter-2', 'js-alliance-2'];
const JUMPSTART_AIR = ['js-airbending', 'js-swordmaster', 'js-warriors', 'js-freedom-fighters', 'js-insurgent-1', 'js-gliding-2', 'js-hei-bai-1'];
const JUMPSTART_FIRE = ['js-powerful-1', 'js-iroh', 'js-roku', 'js-zuko', 'js-fire-nation', 'js-musicians'];
const JUMPSTART_SHRINES = ['js-shrines', 'js-nightmares', 'js-underwater', 'js-roku', 'js-spirit', 'js-iroh', 'js-katara'];
const JUMPSTART_REBELS = ['js-aang', 'js-rebelling-1', 'js-firebending-1', 'js-sparky-sparky-1', 'js-gliding-1', 'js-rebelling-2', 'js-firebending-2', 'js-sparky-sparky-2', 'js-powerful-2'];
for (const [seed, packets] of [[11, BEGINNER_BOX], [12, BEGINNER_BOX], [13, JUMPSTART_EARTH], [14, JUMPSTART_WATER], [15, JUMPSTART_LESSONS], [16, JUMPSTART_FOOD], [17, JUMPSTART_HUNT], [18, JUMPSTART_AIR], [19, JUMPSTART_REBELS], [20, JUMPSTART_FIRE], [21, JUMPSTART_SHRINES]] as const) {
  test(`random play through the screen never shows a hand to the wrong player (seed ${seed})`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const k = seed % 4 % (packets.length - 5);
    await newGame(page, seed, packets.slice(k, k + 3), packets.slice(k + 3, k + 6));
    await playRandomly(page, seed, 250);
    expect(errors).toEqual([]);
  });
}

test('a cast paid with lands goes straight on the stack, and Undo on the hand-off bar takes it back', async ({ page }) => {
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  const vis = (id: string) => page.getByTestId(id).first().isVisible();
  const tapCard = async (l: ReturnType<Page['locator']>) => l.click({ position: await tapPoint(l) });
  /** Lawrence's first hand card that Cast works on now, or null; lands get played on the way. */
  const findCast = async (): Promise<string | null> => {
    for (const card of await page.locator('.hand .card.can').all()) {
      await hold(page, card);
      if (!(await page.getByTestId('card-view').isVisible())) continue;
      const enabled = async (id: string) => (await page.getByTestId(id).count()) > 0 && page.getByTestId(id).isEnabled();
      if (await enabled('action-cast')) return (await card.getAttribute('data-testid'))!.replace('handcard-', '');
      if (await enabled('action-play')) { await page.getByTestId('action-play').click(); return null; }
      await page.getByTestId('close-view').click();
    }
    return null;
  };
  let name: string | null = null;
  for (let i = 0; i < 120 && !name; i++) {
    await page.waitForTimeout(50); // let the view open or close
    if (await vis('beat')) { await page.getByTestId(await vis('beat-end') ? 'beat-end' : 'beat-next').click(); continue; }
    if (await vis('keep')) { await page.getByTestId('keep').click(); continue; }
    if (await page.locator('.prompt .pipbtn').count()) { await page.locator('.prompt .pipbtn').first().click(); continue; }
    if (await vis('handoff')) {
      const lawrence = (await page.getByTestId('handoff').innerText()).startsWith('Lawrence');
      await page.getByTestId(!lawrence && (await vis('bar-pass')) ? 'bar-pass' : 'look').click();
      continue;
    }
    if (await vis('done')) { await tapCard(page.locator('.hand .card.pickable').first()); await page.getByTestId('done').click(); continue; }
    if (await vis('attack')) { await page.getByTestId('attack').click(); continue; }
    if (await vis('block')) { await page.getByTestId('block').click(); continue; }
    if (await vis('pass')) {
      if ((await page.locator('.half.me .name').innerText()) === 'Lawrence' && (name = await findCast())) break;
      if (await vis('pass')) await page.getByTestId('pass').click();
    }
  }
  expect(name).toBeTruthy();
  const hand = await page.locator('.hand .card').count();
  await page.getByTestId('action-cast').click();
  while (await page.locator('.prompt .chipbtn').count()) await page.locator('.prompt .chipbtn').first().click();
  await expect(page.getByTestId('confirm')).toHaveCount(0);
  await expect(page.getByTestId('handoff')).toBeVisible();
  await expect(page.getByTestId('stack-1')).toContainText(name!);
  await expect(page.getByTestId('handoff').getByTestId('menu')).toBeVisible(); // the menu is on every footer
  await page.getByTestId('bar-undo').click();
  // The hand-off was shared (principle 2): the board stays blinded until Lawrence looks again.
  await expect(page.getByTestId('handoff')).toContainText('Lawrence to act');
  await page.getByTestId('look').click();
  await expect(page.getByTestId('handoff')).toHaveCount(0);
  await expect(page.locator('.hand .card')).toHaveCount(hand);
});

test('a new turn announces itself, and the log opens each turn with a banner', async ({ page }) => {
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  // Lawrence passes his turn; Claire passes his end step from the hand-off bar: turn 2 is hers.
  await expect(page.getByTestId('turn-flash')).toContainText('Turn 1'); // the first turn, after the mulligans
  const turn2 = page.getByTestId('turn-flash').filter({ hasText: 'Turn 2' });
  for (let i = 0; i < 8 && !(await turn2.isVisible()); i++) {
    if (await page.getByTestId('bar-pass').isVisible()) await page.getByTestId('bar-pass').click();
    else if (await page.getByTestId('look').isVisible()) await page.getByTestId('look').click();
    else if (await page.getByTestId('attack').isVisible()) await page.getByTestId('attack').click();
    else await page.getByTestId('pass').click();
  }
  // One check of both words: the banner fades by itself, so two checks could fall either side of it.
  await expect(page.getByTestId('turn-flash')).toContainText(/Turn 2[\s\S]*Claire/);
  await expect(page.getByTestId('turn-flash')).toHaveCount(0, { timeout: 4000 }); // it fades by itself
  await page.getByTestId('menu').click();
  await page.getByTestId('log-button').click();
  await expect(page.locator('.log .turn-head')).toContainText(['Mulligans', 'Turn 2 · Claire']); // turn 1 had one event: Lawrence has no creature that can attack
});

test('each player picks a colour the other has not, and the board uses it', async ({ page }) => {
  await page.goto('./?seed=5');
  await page.evaluate(() => localStorage.clear());
  await page.goto('./?seed=5');
  await page.getByTestId('new-game').click();
  await page.getByTestId('name-p1').fill('Lawrence');
  await page.getByTestId('color-p1-green').click();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).click();
  await page.getByTestId('tab-p2').click();
  await page.getByTestId('name-p2').fill('Claire');
  await expect(page.getByTestId('color-p2-green')).toBeDisabled(); // Lawrence's
  await expect(page.getByTestId('color-p2-green')).toHaveText('L');
  await page.getByTestId('color-p2-red').click();
  await expect(page.getByTestId('color-note')).toBeVisible(); // red with green
  await page.getByTestId('color-p2-purple').click();
  await expect(page.getByTestId('color-note')).toHaveCount(0);
  for (const id of ['bb-waterbending', 'bb-allies', 'bb-spells']) await page.getByTestId(`packet-p2-${id}`).click();
  await page.getByTestId('start').click();
  await page.getByTestId('play-first').click();
  const role = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).getPropertyValue('--role').trim());
  expect(await role('.game .p1')).toBe('#62d68f');
  expect(await role('.game .p2')).toBe('#b48cff');
  // A reload comes back to the game with them.
  await page.reload();
  await expect(page.locator('.game')).toBeVisible();
  expect(await role('.game .p1')).toBe('#62d68f');
});

test('setup: a held packet shows its cards; a named game is listed by its name; five games in progress are the most', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.goto('./');
  await page.getByTestId('new-game').click();
  // Hold a packet: its cards in the full view, without picking it.
  const packet = page.getByTestId('packet-p1-bb-firebending');
  const box = (await packet.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.getByTestId('packet-view')).toBeVisible();
  await expect(page.getByTestId('packet-view')).toContainText('card 1 of');
  await page.getByTestId('close-view').click();
  await expect(packet).not.toHaveClass(/\bon\b/);
  // Name the game.
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).click();
  await page.getByTestId('tab-p2').click();
  for (const id of ['bb-waterbending', 'bb-allies', 'bb-spells']) await page.getByTestId(`packet-p2-${id}`).click();
  await expect(page.getByTestId('game-title')).toHaveAttribute('placeholder', / vs /);
  await page.getByTestId('game-title').fill('Friday rematch');
  await page.getByTestId('start').click();
  await page.getByTestId('play-first').click();
  await page.goBack();
  await expect(page.getByTestId('ongoing')).toContainText('Friday rematch');
  // Each row's delete button sits at its right, beside the row, not over it.
  const row = (await page.getByTestId('ongoing').locator('.row-open').first().boundingBox())!;
  const del = (await page.getByTestId('ongoing').locator('[data-testid^=delete-]').first().boundingBox())!;
  expect(del.x).toBeGreaterThanOrEqual(row.x + row.width);
  expect(Math.abs(del.y + del.height / 2 - (row.y + row.height / 2))).toBeLessThan(4);
  // With five in progress, a sixth can't start.
  await page.evaluate(() => {
    const games = JSON.parse(localStorage.getItem('tt3.games') ?? '[]');
    for (let i = 0; i < 4; i++) games.push({ id: `x${i}`, title: `Game ${i}`, names: { p1: 'A', p2: 'B' }, updatedAt: i, turn: 1 });
    localStorage.setItem('tt3.games', JSON.stringify(games));
  });
  await page.reload();
  await expect(page.getByTestId('new-game')).toBeDisabled();
  await expect(page.getByTestId('too-many')).toBeVisible();
});

test("declaring attackers: a tap on a creature that can't attack says why, and never opens the card; a long press does", async ({ page }) => {
  test.setTimeout(180_000);
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  // Play on until someone declares attackers with a creature of the other player's in play.
  for (let i = 0; i < 300; i++) {
    if (await page.getByTestId('attack').isVisible() && await page.locator('.half.opp .field .card').count()) break;
    await playRandomly(page, 19 + i, 1, true);
  }
  await expect(page.getByTestId('attack')).toBeVisible();
  const theirs = page.locator('.half.opp .field .card').first();
  await theirs.click();
  await expect(page.getByTestId('toast')).toContainText("isn't the attacking player's");
  await expect(page.getByTestId('card-view')).toHaveCount(0);
  const box = (await theirs.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.getByTestId('card-view')).toBeVisible();
});

test('pass ahead (») passes until end of turn in one tap, out loud, with no question', async ({ page }) => {
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click();
  // Lawrence's first main phase: one tap passes the rest of the turn, and both players see it said.
  await page.getByTestId('pass-ahead').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.getByTestId('passing-p1')).toHaveText('passes this turn');
  // A crowded stats bar scrolls sideways: the pile icons at its end stay reachable on a phone.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.getByTestId('exile-p1').click();
  await expect(page.locator('.sheet')).toContainText(/exile/i);
  await expect(page.locator('.band, [data-testid="band"]').first()).toContainText(/end step|turn 2/i);
});

test('a line joins each blocker to its attacker, from the declaration until combat damage', async ({ page }) => {
  test.setTimeout(240_000);
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  for (let i = 0; i < 400; i++) {
    if (await page.getByTestId('block').isVisible() && await page.locator('.half.me .field .card.pickable').count()) break;
    await playRandomly(page, 41 + i, 1, true);
  }
  await expect(page.getByTestId('block')).toBeVisible();
  await expect(page.getByTestId('block-lines')).toHaveCount(0);
  await tapPoint(page.locator('.half.me .field .card.pickable').first()).then((p) => page.locator('.half.me .field .card.pickable').first().click({ position: p }));
  const attacker = page.locator('.half.opp .field .card.pickable').first();
  await attacker.click({ position: await tapPoint(attacker) });
  await expect(page.getByTestId('block-lines').locator('line')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/block-lines.png' });
  // Declared: the line stays through the windows after blocks.
  await page.getByTestId('block').click();
  await expect(page.getByTestId('block-lines').locator('line')).toHaveCount(1);
});

test("dividing an attacker's damage: its lines only, each blocker's need, and the cards in view", async ({ page }) => {
  // A random game (scripts/damage-split-game.ts) stopped where Lawrence divides damage among two blockers.
  const game = JSON.parse(readFileSync(new URL('./damage-split-game.json', import.meta.url), 'utf8')) as { choices: unknown[] };
  await page.goto('./');
  await page.evaluate((g) => { localStorage.clear(); localStorage.setItem('tt3.game.damage-split', JSON.stringify({ build: 'test', ...g })); }, game);
  await page.goto('./#game=damage-split');
  if (await page.getByTestId('look').isVisible()) await page.getByTestId('look').click();
  await expect(page.locator('.prompt')).toContainText('Divide');
  await expect(page.getByTestId('block-lines').locator('line')).toHaveCount(2);
  await expect(page.getByTestId('needs')).toHaveCount(2);
  await expect(page.getByTestId('needs').first()).toHaveText(/needs \d+/);
  // Each card a line joins sits inside its row's visible part.
  const joined = await page.locator('.field .card:has(.atk)').all();
  expect(joined.length).toBeGreaterThanOrEqual(3);
  for (const card of joined) {
    const box = (await card.boundingBox())!;
    const row = (await card.locator('xpath=ancestor::*[contains(@class,"field")][1]').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(row.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(row.x + row.width + 1);
  }
  await page.screenshot({ path: 'test-results/damage-split.png' });
});

test('setup sums up a picked deck: creatures by cost, flyers, reach, removal, and a card its lands can\'t cast', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.goto('./');
  await page.getByTestId('new-game').click();
  await expect(page.getByTestId('deck-summary-p1')).toHaveCount(0); // until three are picked
  for (const id of ['js-adaptive', 'js-katara']) await page.getByTestId(`packet-p1-${id}`).click();
  await expect(page.getByTestId('deck-summary-p1')).toHaveCount(0);
  await page.getByTestId('packet-p1-bb-waterbending').click();
  const facts = page.getByTestId('deck-summary-p1');
  await expect(facts).toContainText('22 creatures, by cost: 1 one-drop, 4 at 2, 8 at 3, 5 at 4, 4 at 5 or more');
  await expect(facts).toContainText('Flyers 5 · Reach 0');
  await expect(facts).toContainText("⚠ Glider Kids needs white: your white comes only from 3 Thriving Isle and Bender's Waterskin.");
  await expect(facts).toContainText('Hybrid, castable with your blue mana: Sokka, Lateral Strategist, Cat-Owl.');
  await facts.screenshot({ path: 'test-results/deck-summary.png' });
});

test('a player on random packets sees the draw at the coin flip, keeps their own ticks, and a rematch keeps the decks or switches them', async ({ page }) => {
  await page.goto('./?seed=7');
  await page.getByTestId('new-game').click();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).click();
  await page.getByTestId('random-p1').click();
  const colour = (await page.locator('[data-testid^="color-p1-"]').first().boundingBox())!, choice = (await page.getByTestId('random-p1').boundingBox())!;
  expect(choice.y - (colour.y + colour.height), 'the choice stands clear of the colours').toBeGreaterThanOrEqual(12);
  await expect(page.getByTestId('packet-p1-bb-firebending')).toHaveCount(0);
  await expect(page.getByTestId('tab-p1')).toContainText('random');
  await expect(page.getByTestId('start')).toBeDisabled();
  await page.getByTestId('tab-p2').click();
  for (const id of ['bb-waterbending', 'bb-allies', 'bb-spells']) await page.getByTestId(`packet-p2-${id}`).click();
  // Remembered without starting a game, with the ticks made before it.
  await expect.poll(() => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('tt3.setup')!); return [s.random, s.packets.p2.length]; })).toEqual([{ p1: true, p2: false }, 3]);
  await page.goto('./?seed=7');
  await page.getByTestId('new-game').click();
  await expect(page.getByTestId('random-p1')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('pick-p1').click();
  await expect(page.getByTestId('packet-p1-bb-firebending')).toHaveClass(/\bon\b/);
  await page.getByTestId('random-p1').click();
  await page.getByTestId('start').click();
  await expect(page.getByTestId('random-packets-p2')).toHaveCount(0);
  const draw = await page.getByTestId('random-packets-p1').textContent();
  expect(draw!.split(', ')).toHaveLength(3);
  await page.screenshot({ path: 'test-results/random-packets.png' });
  await page.getByTestId('play-first').click();
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click();
  const packets = () => page.evaluate(() => JSON.parse(localStorage.getItem(`tt3.game.${location.hash.split('=')[1]}`)!).spec.packets);
  const first = await packets(), address = page.url();
  await page.getByTestId('menu').click();
  await page.getByTestId('resign').click();
  await page.getByTestId('confirm-resign').click();
  // The rematch screen shows both decks; Back returns to the finished game.
  await page.getByTestId('rematch').click();
  await expect(page.getByTestId('same-decks')).toHaveAttribute('aria-checked', 'true');
  const mine = (await page.getByTestId('rematch-deck-p1').textContent())!, theirs = (await page.getByTestId('rematch-deck-p2').textContent())!;
  expect(theirs).toBe('Player 2Waterbending · Allies · Spells');
  await page.getByTestId('rematch-back').click();
  await expect(page.getByTestId('result')).toContainText('Player 2 wins');
  // Switched, each player has the other's packets, on the screen and in the game.
  await page.getByTestId('rematch').click();
  await page.getByTestId('switch-decks').click();
  await expect(page.getByTestId('rematch-deck-p1')).toHaveText(theirs.replace('Player 2', 'Player 1'));
  await expect(page.getByTestId('rematch-deck-p2')).toHaveText(mine.replace('Player 1', 'Player 2'));
  await page.screenshot({ path: 'test-results/rematch.png' });
  await page.getByTestId('same-decks').click();
  await page.getByTestId('play-first').click();
  await expect.poll(() => page.url()).not.toBe(address);
  expect(await packets(), 'the same decks').toEqual(first);
  // Back at the first game, whose loser is now a bot's seat: the bot plays first, with the decks switched.
  await page.evaluate((id) => { const key = `tt3.game.${id}`, g = JSON.parse(localStorage.getItem(key)!); g.spec.seats = { p1: { kind: 'claude', persona: 'expert' } }; localStorage.setItem(key, JSON.stringify(g)); localStorage.setItem('tt3.claude.standin', '1'); }, address.split('=').pop()!);
  await page.goto(address);
  await page.reload();
  await page.getByTestId('rematch').click();
  await expect(page.getByTestId('play-first')).toHaveCount(0);
  await page.getByTestId('switch-decks').click();
  await page.getByTestId('start-game').click();
  await expect.poll(() => page.url()).not.toBe(address);
  expect(await packets(), 'switched decks').toEqual({ p1: first.p2, p2: first.p1 });
});
