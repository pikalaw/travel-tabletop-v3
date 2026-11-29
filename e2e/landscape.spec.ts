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
