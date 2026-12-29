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
      // Claude's questions never show to the person: no prompt and nothing to pick while Claude decides.
      const leak = e && document.querySelector('.prompt [data-testid=attack], .prompt [data-testid=block], .prompt [data-testid=done], .prompt [data-testid^=list-], .prompt [data-testid^=option-], .game .pickable');
      if (leak) (window as unknown as { leaks?: string[] }).leaks = [...((window as unknown as { leaks?: string[] }).leaks ?? []), leak.outerHTML.slice(0, 120)];
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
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
  expect(await page.evaluate(() => (window as unknown as { leaks?: string[] }).leaks ?? []), "Claude's questions never show").toEqual([]);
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
  // Claude's memory between moves: five minutes until changed, kept on the device.
  await expect(page.getByTestId('cache-5m')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('cache-1h').click();
  expect(await page.evaluate(() => localStorage.getItem('tt3.claude.cache'))).toBe('1h');
  await page.getByTestId('key-remove').click();
  await expect(page.getByTestId('key-input')).toBeVisible();
  await page.getByTestId('settings-back').click();
  // Without a key, setup says so plainly instead of starting.
  await page.getByTestId('new-game').click();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).click();
  await page.getByTestId('tab-p2').click();
  await page.getByTestId('seat-claude').click();
  // Hold a persona: a line about it, without picking it.
  const azula = page.getByTestId('persona-azula');
  const box = (await azula.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.getByTestId('persona-about')).toContainText('counter the packets you bring');
  await page.getByTestId('persona-about').click();
  await expect(page.getByTestId('persona-about')).toHaveCount(0);
  await expect(azula).not.toHaveClass(/\bon\b/);
  await page.getByTestId('persona-trash-talker').click();
  // Claude's seat takes its persona's name, with no name box of its own.
  await expect(page.getByTestId('tab-p2')).toContainText('Trash-Talker');
  await page.getByTestId('persona-bumi').click();
  await expect(page.getByTestId('tab-p2')).toContainText('Bumi');
  await expect(page.getByTestId('game-title')).toHaveAttribute('placeholder', /vs Bumi$/);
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
  expect(saved.spec.seats).toEqual({ p2: { kind: 'claude', persona: 'trash-talker', model: 'claude-sonnet-5-5', prompt: 'v13', thinking: 'medium' } });
  expect((saved.spec as unknown as { names: { p2: string } }).names.p2).toBe('The Trash-Talker');
  expect(saved.spec.packets.p2).toHaveLength(3);
  expect(errors).toEqual([]);
});

test("Claude's limit, memory and record: its turn pauses at the limit, a reload keeps its side, the record downloads", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.claude.limit', '0.01');
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true }));
    localStorage.setItem('tt3.games', JSON.stringify([{ id: s.id, title: 'Lawrence vs Claude', names: s.names, updatedAt: Date.now(), turn: 0 }]));
  }, spec);
  await page.goto(`./#game=${spec.id}`);
  // Claude plays first; a few stand-in calls pass the one-cent limit, and its turn pauses and asks.
  const failure = page.getByTestId('claude-failure');
  for (let i = 0; i < 40 && !(await failure.isVisible()); i++) await playRandomly(page, 50 + i, 3, false, true);
  await expect(failure).toContainText('past its $0.01 limit');
  await expect(page.getByTestId('claude-retry')).toHaveText('Allow $0.01 more');
  // The menu shows the cost so far against the limit.
  await page.getByTestId('menu').click();
  await expect(page.getByTestId('claude-cost')).toContainText(/Claude so far: \$0\.0\d of this game's \$0\.01 limit/);
  // The record downloads: the game and Claude's side, with its reasoning.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-record').click()]);
  const record = JSON.parse(await (await download.createReadStream()).toArray().then((b) => Buffer.concat(b).toString())) as { spec: { id: string }; choices: unknown[]; claude: { seats: { p2: { records: unknown[] } } } };
  expect(record.spec.id).toBe(spec.id);
  expect(record.claude.seats.p2.records.length).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  // The record carries the whole log, private lines included.
  expect((record as unknown as { log: unknown[] }).log.length).toBeGreaterThan(0);
  // A reload keeps Claude's side (its records and chat; it keeps no conversation): saved with the game, it goes on from there.
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('tt3.game.vs-claude.claude')!) as { seats: { p2: { records: unknown[] } } });
  expect(before.seats.p2.records.length).toBeGreaterThan(0);
  await page.reload();
  await expect(failure).toContainText('past its');
  await page.getByTestId('claude-retry').click();
  // Allowing more raises the game's limit by that much: Claude goes on (or, past the raised limit too, pauses at it).
  await expect.poll(async () => page.evaluate(() => (JSON.parse(localStorage.getItem('tt3.game.vs-claude.claude')!) as { allowed: number }).allowed)).toBeCloseTo(0.01);
  await expect.poll(async () => page.evaluate(() => document.querySelector('[data-testid=claude-failure]')?.textContent ?? '')).not.toContain('$0.01 limit');
  expect(errors).toEqual([]);
});

test('personas: add, export, import and delete your own; the built-in ones are read-only; yours show in setup; offline, Claude is disabled', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  await page.getByTestId('settings-button').click();
  await expect(page.getByTestId('prices')).toContainText('per million tokens');
  await expect(page.getByTestId('export-refusals')).toHaveText('Export (0)');
  await page.getByTestId('open-personas').click();
  // The built-in ones show their text, with nothing to change.
  await expect(page.getByTestId('builtin-teacher').locator('button')).toHaveText(['Show']);
  await expect(page.getByTestId('persona-export-all')).toBeDisabled();
  await page.getByTestId('persona-add').click();
  await page.getByTestId('persona-name').fill('The Grumpy Uncle');
  await page.getByTestId('persona-play').fill('You are a grumpy uncle who hates losing.');
  await expect(page.getByTestId('persona-save')).toBeDisabled(); // all three texts are needed
  await page.getByTestId('persona-short').fill('grumble, block everything');
  await page.getByTestId('persona-pick').fill('Big, slow creatures.');
  await page.getByTestId('persona-save').click();
  await expect(page.getByTestId('own-The Grumpy Uncle')).toBeVisible();
  // Export one, then import it back: it comes in as a copy, never over the original.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('persona-export').click()]);
  const path = await download.path();
  await page.getByTestId('persona-file').setInputFiles(path);
  await expect(page.getByTestId('persona-note')).toHaveText('Imported The Grumpy Uncle (2).');
  await expect(page.getByTestId('own-The Grumpy Uncle (2)')).toBeVisible();
  await page.getByTestId('persona-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') });
  await expect(page.getByTestId('persona-note')).toContainText('No personas');
  // Delete asks first.
  await page.getByTestId('own-The Grumpy Uncle (2)').getByTestId('persona-delete').click();
  await page.getByTestId('persona-delete-yes').click();
  await expect(page.getByTestId('own-The Grumpy Uncle (2)')).toHaveCount(0);
  await page.getByTestId('personas-back').click();
  await page.getByTestId('settings-back').click();
  await page.getByTestId('new-game').click();
  await page.getByTestId('tab-p2').click();
  await page.getByTestId('seat-claude').click();
  await expect(page.locator('[data-testid^="persona-own-"]')).toHaveText('The Grumpy Uncle');
  await context.setOffline(true);
  await expect(page.getByTestId('seat-claude')).toBeDisabled();
  await expect(page.getByTestId('claude-offline')).toBeVisible();
  await expect(page.getByTestId('seat-person')).toHaveAttribute('aria-checked', 'true');
  await context.setOffline(false);
  await expect(page.getByTestId('seat-claude')).toBeEnabled();
  expect(errors).toEqual([]);
});

test("chat: Claude's name opens the chat, it answers right away, and the chat is in the log", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 }); // the smallest phone: the space check
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true }));
    localStorage.setItem('tt3.games', JSON.stringify([{ id: s.id, title: 'Lawrence vs Claude', names: s.names, updatedAt: Date.now(), turn: 0 }]));
  }, spec);
  await page.goto(`./#game=${spec.id}`);
  await page.getByTestId('chat-p2').click();
  await expect(page.getByTestId('chat-sheet')).toContainText('Nothing said yet');
  await page.getByTestId('chat-input').fill('Good luck!');
  await page.getByTestId('chat-send').click();
  await expect(page.getByTestId('chat-sheet')).toContainText('Lawrence Good luck!');
  await expect(page.getByTestId('chat-sheet')).toContainText('Claude (stand-in) heard: Good luck!');
  await page.screenshot({ path: 'test-results/chat-sheet.png' });
  await page.getByTestId('close-sheet').click();
  // Another line, sent from the sheet and answered while it's closed, shows as a bubble.
  await page.getByTestId('chat-p2').click();
  await page.getByTestId('chat-input').fill('Nice play');
  await page.getByTestId('chat-input').press('Enter');
  await expect(page.getByTestId('chat-sheet')).toContainText('heard: Nice play');
  await page.getByTestId('close-sheet').click();
  await expect(page.getByTestId('chat-sheet')).toHaveCount(0);
  // The chat is in the log, as speech.
  await page.getByTestId('menu').click();
  await page.getByTestId('log-button').click();
  await expect(page.getByTestId('log-chat')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test("chat in landscape: the box under the docked log; Claude's reply shows in a bubble over its battlefield until a tap dismisses it", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('./');
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true }));
  }, spec);
  await page.goto(`./#game=${spec.id}`);
  const side = page.locator('.side');
  await side.getByTestId('chat-input').fill('Ready?');
  await side.getByTestId('chat-send').click();
  await expect(page.getByTestId('speech')).toContainText('heard: Ready?');
  await expect(side.getByTestId('log-chat')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/chat-bubble.png' });
  await page.waitForTimeout(6_000); // it stays until tapped
  await expect(page.getByTestId('speech')).toContainText('heard: Ready?');
  await page.getByTestId('speech').click();
  await expect(page.getByTestId('speech')).toHaveCount(0);
});

test("undo back through one pass of Claude's: the person's move and Claude's pass go, and Claude forgets the pass", async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true }));
    localStorage.setItem('tt3.games', JSON.stringify([{ id: s.id, title: 'Lawrence vs Claude', names: s.names, updatedAt: Date.now(), turn: 0 }]));
  }, spec);
  await page.goto(`./#game=${spec.id}`);
  type Logged = { player: string; auto: boolean; choice: { kind: string } };
  const saved = () => page.evaluate(() => ({
    choices: (JSON.parse(localStorage.getItem('tt3.game.vs-claude')!) as { choices: Logged[] }).choices,
    records: (JSON.parse(localStorage.getItem('tt3.game.vs-claude.claude') ?? '{"seats":{}}') as { seats: { p2?: { records: { undone?: boolean }[] } } }).seats.p2?.records ?? [],
  }));
  // Play until the person's move was answered by a pass of Claude's, and it's the person's turn to decide.
  let found = false;
  for (let i = 0; i < 150 && !found; i++) {
    await playRandomly(page, 70 + i, 1, false, true);
    await expect(page.getByTestId('thinking')).toHaveCount(0, { timeout: 20_000 }); // look once Claude has answered
    const manual = (await saved()).choices.filter((c) => !c.auto);
    found = manual.at(-1)?.player === 'p2' && manual.at(-1)?.choice.kind === 'pass' && manual.at(-2)?.player === 'p1' && await page.getByTestId('undo').isEnabled();
  }
  expect(found, 'a pass of Claude after a move of the person').toBe(true);
  const before = await saved();
  const manual = before.choices.filter((c) => !c.auto);
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('confirm-undo'), 'no confirmation for Claude\'s pass').toHaveCount(0);
  // Both moves are gone, Claude's decision is marked undone, and Undo stops there (never past more of Claude's).
  await expect.poll(async () => (await saved()).choices.filter((c) => !c.auto).length).toBe(manual.length - 2);
  expect((await saved()).records.at(-1)!.undone).toBe(true);
  // Redo brings back the person's move, then stops: Claude passes again for itself.
  await page.getByTestId('menu').click();
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect.poll(async () => (await saved()).choices.filter((c) => !c.auto).length).toBeGreaterThanOrEqual(manual.length - 1);
  await expect.poll(async () => (await saved()).records.length, { timeout: 20_000 }).toBeGreaterThan(before.records.length);
  expect(errors).toEqual([]);
});

test.describe('on a phone held sideways', () => {
  test.use({ viewport: { width: 923, height: 411 } }); // Lawrence's phone, in CSS pixels
  test('against Claude in landscape, a tall band squeezes the log, never the chat box or the footer', async ({ page }) => {
    await page.goto('./');
    await page.evaluate((s) => {
      localStorage.clear();
      localStorage.setItem('tt3.claude.standin', '1');
      localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true }));
    }, spec);
    await page.goto(`./#game=${spec.id}`);
    await expect(page.locator('.side .chat-box')).toBeVisible();
    // A step played back makes the band tall (120 px of card and lines, more with a long prompt):
    // stand in for one, a little taller, so the column is as squeezed as it gets.
    await page.addStyleTag({ content: '.board.landscape .side .band { height: 150px !important; min-height: 150px !important; }' });
    // And a long playback prompt (here Claude is thinking, so there is none): 170 px, as tall as a three-line one with its hint.
    await page.evaluate(() => { const d = document.createElement('div'); d.className = 'prompt'; d.style.height = '170px'; document.querySelector('.side .foot')!.before(d); });
    const [chat, band, foot] = await Promise.all(['.side .chat-box', '.side .band', '.side .foot'].map((s) => page.locator(s).boundingBox()));
    expect(chat!.y + chat!.height, 'the chat box ends above the band').toBeLessThanOrEqual(band!.y + 1);
    expect(foot!.y + foot!.height, 'the footer stays on screen').toBeLessThanOrEqual(411 + 1);
  });
});

test("the advisor: 💡 on the person's decision opens advice above the choices; a tap folds it; Tell me more asks again; answering clears it; it's in the log", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('./');
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true }));
    localStorage.setItem('tt3.games', JSON.stringify([{ id: s.id, title: 'Lawrence vs Claude', names: s.names, updatedAt: Date.now(), turn: 0 }]));
  }, spec);
  await page.goto(`./#game=${spec.id}`);
  await expect(page.getByTestId('keep')).toBeVisible(); // Lawrence's mulligan
  await expect(page.getByTestId('advice')).toHaveCount(0); // on request only
  await page.getByTestId('advice-ask').click();
  const box = page.getByTestId('advice');
  await expect(page.getByTestId('advice-text')).toHaveText('stand-in');
  await expect(page.getByTestId('advice-input')).toHaveAttribute('placeholder', 'Tell me more');
  // A tap folds it to one line; another opens it.
  await page.getByTestId('advice-toggle').click();
  await expect(box).toHaveClass(/folded/);
  await expect(page.getByTestId('advice-input')).toHaveCount(0);
  await page.getByTestId('advice-toggle').click();
  await expect(box).not.toHaveClass(/folded/);
  // Tell me more: empty asks for more; typed asks that.
  await page.getByTestId('advice-send').click();
  await expect(page.getByTestId('advice-text')).toContainText('(stand-in) more: Tell me more');
  await page.getByTestId('advice-input').fill('Is this hand slow?');
  await page.getByTestId('advice-send').click();
  await expect(page.getByTestId('advice-text')).toContainText('(stand-in) more: The player asks: "Is this hand slow?"');
  await page.screenshot({ path: 'test-results/advice-box.png' });
  // Answering the decision clears it; the advice stays in the log as the person's private lines.
  await page.getByTestId('keep').click();
  await expect(page.getByTestId('advice')).toHaveCount(0);
  await page.getByTestId('menu').click();
  await page.getByTestId('log-button').click();
  await expect(page.getByTestId('log-advice')).toHaveCount(3);
  await expect(page.getByTestId('log-advice').nth(2)).toContainText('You asked: “Is this hand slow?”');
  // Saved with the game, and never in Claude's chat.
  const side = await page.evaluate((id) => JSON.parse(localStorage.getItem(`tt3.game.${id}.claude`)!) as { advisor: { lines: unknown[] }; seats: { p2?: { chat?: unknown[] } } }, spec.id);
  expect(side.advisor.lines).toHaveLength(3);
  expect(side.seats.p2?.chat ?? []).toHaveLength(0);
});

test('a game between two people has no advisor', async ({ page }) => {
  await page.goto('./');
  await page.evaluate((s) => {
    localStorage.clear();
    const { seats: _c, ...two } = s;
    localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: two, choices: [], facing: 'p1', revealed: true }));
  }, spec);
  await page.goto(`./#game=${spec.id}`);
  if (await page.getByTestId('look').isVisible()) await page.getByTestId('look').click();
  await expect(page.getByTestId('keep')).toBeVisible();
  await expect(page.getByTestId('advice-ask')).toHaveCount(0);
});

test('Gemini plays a persona: Settings keeps its key beside Claude\'s; setup offers a bot for each key', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?seed=6');
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('tt3.gemini.key', 'AIzaTest00000000000000000000000000wxyz'); });
  await page.goto('./?seed=6');
  // Settings: each provider's key on its own, Gemini's masked, Claude's still to enter.
  await page.getByTestId('settings-button').click();
  await expect(page.getByTestId('gemini-key-masked')).toHaveText('AIzaTest00…wxyz');
  await expect(page.getByTestId('key-input')).toBeVisible();
  // Each provider's thinking, at its default until changed; the game below plays at the level chosen.
  await expect(page.getByTestId('gemini-thinking-low')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('claude-thinking-medium')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('gemini-thinking-medium').click();
  // Gemini's model, 3.8 Flash until changed; the game below plays on the one chosen.
  await expect(page.getByTestId('gemini-model-gemini-3.8-flash')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gemini-model-prices')).toContainText('Helium $1.5 in, $7.5 out');
  await page.getByTestId('gemini-model-gemini-helium').click();
  await expect(page.getByTestId('claude-model-claude-sonnet-5-5')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('claude-model-prices')).toContainText('Opus 5.5 $4 in, $20 out');
  await page.getByTestId('settings-back').click();
  // With only Gemini's key, Player 2 is a person or Gemini.
  await page.getByTestId('new-game').click();
  await page.getByTestId('tab-p2').click();
  await expect(page.getByTestId('seat-gemini')).toBeVisible();
  await expect(page.getByTestId('seat-claude')).toHaveCount(0);
  // With both (the stand-in stands in for both): a person, Claude or Gemini, and nothing more to choose.
  await page.evaluate(() => localStorage.setItem('tt3.claude.standin', '1'));
  await page.goto('./?seed=6');
  await page.getByTestId('new-game').click();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p1-${id}`).click();
  await page.getByTestId('tab-p2').click();
  await expect(page.getByTestId('seat-claude')).toBeVisible();
  await page.getByTestId('seat-gemini').click();
  await expect(page.getByTestId('seat-gemini')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-testid^="provider-"]')).toHaveCount(0);
  await page.getByTestId('persona-bumi').click();
  await page.getByTestId('packets-claude').click();
  await expect(page.getByTestId('packets-claude')).toHaveText('Gemini picks');
  await page.getByTestId('start').click();
  const aiWon = await page.getByTestId('start-game').isVisible({ timeout: 15_000 }).catch(() => false);
  if (aiWon) await page.getByTestId('start-game').click(); else await page.getByTestId('play-first').click();
  await playRandomly(page, 6, 60, false, true);
  await expect(page.getByTestId('handoff')).toHaveCount(0);
  const saved = await page.evaluate(() => {
    const ids = JSON.parse(localStorage.getItem('tt3.games')!) as { id: string }[];
    const g = JSON.parse(localStorage.getItem(`tt3.game.${ids[0]!.id}`)!) as { spec: { seats: unknown; packets: { p2: string[] } }; choices: { player: string; auto: boolean }[] };
    const side = JSON.parse(localStorage.getItem(`tt3.game.${ids[0]!.id}.claude`) ?? 'null') as { seats: Record<string, { brain: { provider: string } }> } | null;
    return { spec: g.spec, moves: g.choices.filter((c) => c.player === 'p2' && !c.auto).length, provider: side?.seats.p2?.brain.provider };
  });
  expect(saved.spec.seats).toEqual({ p2: { kind: 'gemini', persona: 'bumi', model: 'gemini-helium', prompt: 'v1', thinking: 'medium' } });
  expect(saved.spec.packets.p2).toHaveLength(3);
  expect(saved.moves).toBeGreaterThan(0);
  expect(saved.provider).toBe('gemini');
  // The next setup starts with the same Player 2: Gemini, Bumi, Gemini picking.
  await page.goto('./');
  await page.getByTestId('new-game').click();
  await page.getByTestId('tab-p2').click();
  await expect(page.getByTestId('seat-gemini')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('persona-bumi')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('packets-claude')).toHaveAttribute('aria-checked', 'true');
  // A remembered persona that's since gone is the first one.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('tt3.setup')!); s.opponent.persona = 'gone'; localStorage.setItem('tt3.setup', JSON.stringify(s)); });
  await page.goto('./');
  await page.getByTestId('new-game').click();
  await page.getByTestId('tab-p2').click();
  await expect(page.getByTestId('seat-gemini')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-testid^="persona-"][aria-checked="true"]')).toHaveCount(1);
  await expect(page.getByTestId('persona-bumi')).toHaveAttribute('aria-checked', 'false');
  // A change is remembered as it's made, without starting a game; packets picked for Player 2 stay
  // picked while the bot chooses its own.
  await page.getByTestId('persona-bumi').click();
  await page.getByTestId('packets-you').click();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await page.getByTestId(`packet-p2-${id}`).click();
  await page.getByTestId('packets-random').click();
  // The pick is saved just after the screen updates: wait for it before leaving (CI is slow enough to beat it).
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('tt3.setup')!).opponent.packets)).toBe('random');
  await page.goto('./');
  await page.getByTestId('new-game').click();
  await page.getByTestId('tab-p2').click();
  await expect(page.getByTestId('persona-bumi')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('packets-random')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('packets-you').click();
  for (const id of ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial']) await expect(page.getByTestId(`packet-p2-${id}`)).toHaveClass(/\bon\b/);
  await page.getByTestId('seat-person').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('tt3.setup')!).opponent.bot)).toBe(false);
  await page.goto('./');
  await page.getByTestId('new-game').click();
  await page.getByTestId('tab-p2').click();
  await expect(page.getByTestId('seat-person')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});
