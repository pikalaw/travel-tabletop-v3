import { test } from '@playwright/test';
import { playRandomly } from './play';
const spec = {
  id: 'vs-claude', names: { p1: 'Lawrence', p2: 'Claude' }, first: 'p2', seed: 31,
  packets: { p1: ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], p2: ['bb-waterbending', 'bb-allies', 'bb-spells'] },
  seats: { p2: { kind: 'claude', persona: 'teacher' } },
};
test.use({ viewport: { width: 923, height: 411 }, deviceScaleFactor: 2 });
test('shot', async ({ page }) => {
  test.setTimeout(200_000);
  await page.goto('./');
  await page.evaluate((s) => { localStorage.clear(); localStorage.setItem('tt3.claude.standin', '1'); localStorage.setItem(`tt3.game.${s.id}`, JSON.stringify({ build: 'test', spec: s, choices: [], facing: 'p1', revealed: true })); }, spec);
  await page.goto(`./#game=${spec.id}`);
  let done = false, beats = 0;
  const watch = (async () => {
    for (let i = 0; i < 3000 && !done; i++) {
      if (await page.getByTestId('beat').isVisible().catch(() => false)) {
        beats++;
        if (beats === 3) {
          const box = async (sel: string) => JSON.stringify(await page.locator(sel).first().boundingBox());
          console.log('BOXES logchat', await box('.side .log-with-chat'), 'chat', await box('.side .chat-box'), 'band', await box('.side .band'), 'prompt', await box('.side .prompt'), 'foot', await box('.side .foot'));
          await page.screenshot({ path: '/tmp/squeeze.png' }); done = true;
        }
      }
      await page.waitForTimeout(100);
    }
  })();
  await playRandomly(page, 41, 60, false, true).catch((e) => console.log('ERR', String(e).slice(0, 200)));
  done = true; await watch;
  console.log('BEATS', beats);
});
