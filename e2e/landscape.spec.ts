/** Landscape (an iPad held sideways): the board on the left, the side column on the right, the same game. */
import { expect, test } from '@playwright/test';
import { newGame, playRandomly } from './play';

test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

test('the side column holds the turn line, the log, the prompt and the footer; turning the device switches layouts', async ({ page }) => {
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click(); await page.getByTestId('keep').click();
  await page.getByTestId('look').click();
  const side = page.locator('.side');
  await expect(side.getByTestId('band')).toBeVisible();
  await expect(side.getByTestId('log-docked')).toContainText('keeps');
  await expect(side.locator('.foot')).toBeVisible();
  const field = (await page.getByTestId('field-p1').boundingBox())!;
  const column = (await side.boundingBox())!;
  expect(column.x).toBeGreaterThanOrEqual(field.x + field.width - 1); // to the right of the battlefields
  expect(column.height).toBeGreaterThan(780); // the full height
  // Turned upright, the portrait layout; sideways again, the side column.
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(page.locator('.side')).toHaveCount(0);
  await expect(page.getByTestId('band')).toBeVisible();
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(page.locator('.side')).toHaveCount(1);
});

for (const seed of [31, 32]) {
  test(`random play in landscape never shows a hand to the wrong player (seed ${seed})`, async ({ page }) => {
    test.setTimeout(180_000);
    await newGame(page, seed, ['js-firebending-1', 'js-iroh', 'js-zuko'], ['js-katara', 'js-underwater', 'js-earth-kingdom-1']);
    await playRandomly(page, seed, 200);
    await expect(page.locator('.game')).toHaveJSProperty('scrollLeft', 0);
  });
}

test("nothing sits under the device's own bars: the status bar on top, the home indicator below", async ({ page }) => {
  // iOS reports these through env(safe-area-inset-*); every screen reads them as --safe-*.
  const bars = async () => { await page.addStyleTag({ content: ':root { --safe-top: 24px; --safe-bottom: 20px; }' }); };
  const clear = async (sel: string) => {
    const b = (await page.locator(sel).first().boundingBox())!;
    expect(b.y, `${sel} starts below the status bar`).toBeGreaterThanOrEqual(24);
    expect(b.y + b.height, `${sel} ends above the home indicator`).toBeLessThanOrEqual(820 - 20 + 0.5);
  };
  await page.goto('./');
  await bars();
  await clear('.home h1');
  await page.getByTestId('new-game').click();
  await clear('.setup-head');
  await clear('.setup-foot');
  await newGame(page, 7, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  await bars();
  await clear('.half.opp .stats');
  await clear('.side .foot');
});
