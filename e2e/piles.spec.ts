/**
 * The pile sheets (PRD, "The pile icons", "The pile sheets"): from Lawrence's second game against
 * Claude, turn 12, with his Zhao airbended in exile, which he didn't know he could recast.
 */
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const saved = JSON.parse(readFileSync(new URL('./airbended-game.json', import.meta.url), 'utf8')) as { spec: { id: string } };

test.use({ viewport: { width: 390, height: 844 } });

test('an airbended card: the Exile icon says cast, and its tall sheet says why and for how much, with Cast', async ({ page }) => {
  await page.goto('./');
  await page.evaluate((game) => {
    localStorage.clear();
    localStorage.setItem('tt3.claude.standin', '1');
    localStorage.setItem('tt3.game.airbended', JSON.stringify({ build: 'test', revealed: true, ...game }));
  }, saved);
  await page.goto('./#game=airbended');
  await expect(page.getByTestId('exile-p1')).toContainText('· cast');
  await page.getByTestId('exile-p1').click();
  const zhao = page.getByTestId('pile-Zhao, Ruthless Admiral');
  await expect(zhao.getByTestId('pile-link')).toHaveText('Airbended: Lawrence may cast it for {2}');
  await page.screenshot({ path: 'test-results/pile-sheet.png' });
  // The sheet is nearly the whole screen and the card large enough to read.
  expect((await page.locator('.sheet.tall .sheet-inner').boundingBox())!.height).toBeGreaterThan(700);
  expect((await zhao.locator('img').boundingBox())!.width).toBeGreaterThan(280);
  // Cast casts it: for {2}, nothing to choose, so it goes straight on the stack and resolves.
  await zhao.getByTestId('pile-cast-Zhao, Ruthless Admiral').click();
  await expect(page.locator('.sheet.tall')).toHaveCount(0);
  await expect(page.locator('.prompt')).toContainText('Zhao, Ruthless Admiral resolves');
  await expect(page.getByTestId('exile-p1')).not.toContainText('· cast');
});
