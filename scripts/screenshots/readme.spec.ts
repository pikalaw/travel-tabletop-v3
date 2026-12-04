/**
 * The README's screenshots, taken from Lawrence's own game against Claude playing Katara
 * (e2e/finished-game.json, with the game's real chat in katara-chat.json). The stand-in is Claude's
 * brain, so nothing calls the API; the shots show the game where it stood, so the stand-in never
 * gets to move. Not part of the test gate. Run:
 *
 *   npx playwright test --config scripts/screenshots/playwright.config.ts
 *
 * and the pictures land in docs/images/readme-*.jpg.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const game = JSON.parse(readFileSync(new URL('../../e2e/finished-game.json', import.meta.url), 'utf8')) as { spec: { id: string; names: Record<string, string> }; choices: unknown[] };
const chat = JSON.parse(readFileSync(new URL('./katara-chat.json', import.meta.url), 'utf8')) as { at: number }[];
const spec = { ...game.spec, id: 'katara', names: { ...game.spec.names, p2: 'Katara' } };
const out = (name: string) => `docs/images/readme-${name}.jpg`;

/** Choices that stop on turn 12, Lawrence about to declare attackers; the game's log then holds 94 events. */
const TURN_12_ATTACK = 264;

/** Opens the game after its first `choices`, with the chat said by then (all of it for the whole game). */
async function open(page: Page, choices: number, events = Infinity) {
  await page.goto('./');
  await page.evaluate(({ s, c }) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'readme', spec: s, choices: c }));
    localStorage.setItem('tt3.games', JSON.stringify([{ id: s.id, title: 'Lawrence vs Katara', names: s.names, updatedAt: Date.now(), turn: 0 }]));
  }, { s: spec, c: game.choices.slice(0, choices) });
  await page.goto(`./#game=${spec.id}`);
  await expect(page.locator('.game')).toBeVisible();
  // A line to Claude makes its side (the stand-in answers it); the game's own chat then replaces both, and the game opens again.
  // Sideways the chat box sits under the log; upright it's in the chat sheet.
  const docked = await page.locator('.side .chat-box').isVisible();
  if (!docked) await page.getByTestId('chat-p2').click();
  const box = docked ? page.locator('.side') : page.locator('body');
  await box.getByTestId('chat-input').fill('hello');
  await box.getByTestId('chat-send').click();
  await expect(page.getByTestId(docked ? 'speech' : 'chat-sheet')).toContainText('heard: hello');
  await page.waitForFunction((id) => !!localStorage.getItem(`tt3.game.${id}.claude`), spec.id);
  await page.evaluate(({ id, lines }) => {
    const side = JSON.parse(localStorage.getItem(`tt3.game.${id}.claude`)!) as { seats: { p2: { chat?: unknown[]; inbox?: unknown[] } } };
    side.seats.p2.chat = lines;
    side.seats.p2.inbox = [];
    localStorage.setItem(`tt3.game.${id}.claude`, JSON.stringify(side));
  }, { id: spec.id, lines: chat.filter((l) => l.at <= events) });
  await page.reload();
  await expect(page.locator('.game')).toBeVisible();
}

test.describe('portrait', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

  test('the board in the middle of a game', async ({ page }) => {
    await open(page, TURN_12_ATTACK, 94);
    await expect(page.getByTestId('attack')).toBeVisible();
    await page.screenshot({ path: out('board'), quality: 85 });
  });

  test("the chat with Claude's Katara", async ({ page }) => {
    await open(page, game.choices.length);
    await page.getByTestId('chat-p2').click();
    await expect(page.getByTestId('chat-sheet')).toContainText('The tide always comes back in');
    await page.screenshot({ path: out('chat'), quality: 85 });
  });

  test('setup against Claude', async ({ page }) => {
    await page.goto('./');
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tt3.claude.standin', '1'); });
    await page.goto('./');
    await page.getByTestId('new-game').click();
    for (const id of ['js-kyoshi', 'js-earthbending-2', 'js-powerful-1']) await page.getByTestId(`packet-p1-${id}`).click();
    await page.getByTestId('name-p1').fill('Lawrence');
    await page.getByTestId('tab-p2').click();
    await page.getByTestId('seat-claude').click();
    await page.getByTestId('persona-katara').click();
    await expect(page.getByTestId('tab-p2')).toContainText('Katara');
    await page.screenshot({ path: out('setup'), quality: 85 });
  });

  test('watching the finished game again', async ({ page }) => {
    await open(page, game.choices.length);
    await page.getByTestId('replay-start').click();
    for (let i = 0; i < 14; i++) await page.getByTestId('replay-turn-next').click();
    await expect(page.getByTestId('replay')).toContainText('Turn 14');
    await page.screenshot({ path: out('replay'), quality: 85 });
  });
});

test.describe('landscape', () => {
  test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 });

  test('the board on a tablet held sideways, log and chat beside it', async ({ page }) => {
    await open(page, TURN_12_ATTACK, 94);
    await expect(page.getByTestId('attack')).toBeVisible();
    await page.screenshot({ path: out('landscape'), quality: 85 });
  });
});
