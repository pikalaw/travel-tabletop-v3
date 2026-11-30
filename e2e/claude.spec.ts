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
  await page.goto('./');
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true }));
    localStorage.setItem('tt3.games', JSON.stringify([{ id: s.id, title: 'Lawrence vs Claude', names: s.names, updatedAt: Date.now(), turn: 0 }]));
  }, spec);
  await page.goto(`./#game=${spec.id}`);
  // Claude plays first: it decides its mulligan, in its colour, with nobody to hand the phone to.
  // Read in the page, in one go: Claude may answer, and the same element become the person's footer, between two reads.
  const footer = await page.waitForFunction(() => {
    const e = document.querySelector<HTMLElement>('[data-testid=thinking]');
    return e ? { text: (e.textContent ?? '').replace(/\s+/g, ' '), cls: e.className } : null;
  }).then((h) => h.jsonValue());
  expect(footer!.text).toContain('Claude is thinking');
  expect(footer!.cls, "the footer is in Claude's colour (principle 7)").toMatch(/\bp2\b/);
  for (let round = 0; round < 12; round++) {
    await playRandomly(page, 31 + round, 40, false, true);
    if (await page.getByTestId('home').isVisible().catch(() => false)) break;
    await expect(page.getByTestId('handoff'), 'nothing ever hands off').toHaveCount(0);
    const facing = await page.locator('.game').getAttribute('data-facing');
    expect(facing, 'the board faces the person').toBe('p1');
  }
  expect(errors).toEqual([]);
  // Claude answered on its own: the log has its moves.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tt3.game.vs-claude')!) as { choices: { player: string; auto: boolean }[] });
  expect(saved.choices.filter((c) => c.player === 'p2' && !c.auto).length).toBeGreaterThan(5);
});
