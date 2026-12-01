/**
 * A game against Claude (v3.5 M4), played by the stand-in brain so no test calls the API: one person
 * at the device, so the board faces them all game, their hand shows, nothing hands off, and while
 * Claude decides the footer says so in Claude's colour.
 */
import { expect, test } from '@playwright/test';
import { playRandomly } from './play';

const spec = {
  id: 'vs-claude', names: { p1: 'Lawrence', p2: 'Claude' }, first: 'p2', seed: 31,
  packets: { p1: ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], p2: ['bb-waterbending', 'bb-allies', 'bb-spells'] },
  seats: { p2: { kind: 'claude', persona: 'teacher' } },
};

test('a whole game against Claude: the board faces the person, their hand shows, Claude answers its own questions', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message + '\n' + (e.stack ?? '')));
  // Note the first "thinking" footer as it appears: Claude may finish a quick decision before a test could look.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const e = document.querySelector<HTMLElement>('[data-testid=thinking]');
      const w = window as unknown as { firstThinking?: { text: string; cls: string } };
      if (e && !w.firstThinking) w.firstThinking = { text: (e.textContent ?? '').replace(/\s+/g, ' '), cls: e.className };
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto('./');
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true }));
    localStorage.setItem('tt3.games', JSON.stringify([{ id: s.id, title: 'Lawrence vs Claude', names: s.names, updatedAt: Date.now(), turn: 0 }]));
  }, spec);
  await page.goto(`./#game=${spec.id}`);
  for (let round = 0; round < 12; round++) {
    await playRandomly(page, 31 + round, 40, false, true);
    if (await page.getByTestId('home').isVisible().catch(() => false)) break;
    await expect(page.getByTestId('handoff'), 'nothing ever hands off').toHaveCount(0);
    const facing = await page.locator('.game').getAttribute('data-facing');
    expect(facing, 'the board faces the person').toBe('p1');
  }
  expect(errors).toEqual([]);
  // While Claude decided, the footer said so, in Claude's colour (principle 7).
  const footer = await page.evaluate(() => (window as unknown as { firstThinking?: { text: string; cls: string } }).firstThinking);
  expect(footer?.text).toContain('Claude is thinking');
  expect(footer?.cls).toMatch(/\bp2\b/);
  // Claude answered on its own: the log has its moves.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tt3.game.vs-claude')!) as { choices: { player: string; auto: boolean }[] });
  expect(saved.choices.filter((c) => c.player === 'p2' && !c.auto).length).toBeGreaterThan(5);
});

test('setting up a game against Claude: Settings keeps the key, setup picks Claude and its packets', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?seed=5');
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tt3.claude.key', 'sk-ant-test-0000000000-abcd'); });
  await page.goto('./?seed=5');
  // Settings: the key shows masked, and Remove takes it away.
  await page.getByTestId('settings-button').click();
  await expect(page.getByTestId('key-masked')).toHaveText('sk-ant-tes…abcd');
  await page.getByTestId('key-remove').click();
  await expect(page.getByTestId('key-input')).toBeVisible();
  await page.getByTestId('settings-back').click();
  // Without a key, setup says so plainly instead of starting.
  await page.getByTestId('new-game').click();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).click();
  await page.getByTestId('tab-p2').click();
  await page.getByTestId('seat-claude').click();
  await page.getByTestId('persona-trash-talker').click();
  await page.getByTestId('packets-claude').click();
  await page.getByTestId('start').click();
  await expect(page.getByTestId('setup-problem')).toContainText('API key');
  // With the stand-in as Claude's brain, Claude picks its packets and the game starts.
  await page.evaluate(() => localStorage.setItem('tt3.claude.standin', '1'));
  await page.getByTestId('start').click();
  const claudeWon = await page.getByTestId('start-game').isVisible({ timeout: 15_000 }).catch(() => false);
  if (claudeWon) await page.getByTestId('start-game').click(); else await page.getByTestId('play-first').click();
  await expect(page.locator('.game')).toHaveAttribute('data-facing', 'p1');
  await playRandomly(page, 5, 60, false, true);
  await expect(page.getByTestId('handoff')).toHaveCount(0);
  const saved = await page.evaluate(() => { const ids = JSON.parse(localStorage.getItem('tt3.games')!) as { id: string }[]; return JSON.parse(localStorage.getItem(`tt3.game.${ids[0]!.id}`)!) as { spec: { seats: unknown; packets: { p2: string[] } } }; });
  expect(saved.spec.seats).toEqual({ p2: { kind: 'claude', persona: 'trash-talker' } });
  expect(saved.spec.packets.p2).toHaveLength(3);
  expect(errors).toEqual([]);
});
