import { test, expect } from '@playwright/test';
import { newGame } from './play';

test('the home screen loads with its version and no errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Travel Tabletop' })).toBeVisible();
  await expect(page.locator('.version')).toHaveText(/^v\d+\.\d+\.\d+ · \w+$/);
  // Momo shows always, even with no games, from his card's art.
  await expect(page.getByTestId('momo')).toBeVisible();
  expect(await page.getByTestId('momo').evaluate((e) => getComputedStyle(e).backgroundImage)).toMatch(/cards\/6e460810.*\.jpg/);
  await page.screenshot({ path: 'test-results/home-momo.png' });
  expect(errors).toEqual([]);
});

test('the home screen counts the bundled pool, and card images are served', async ({ page, request }) => {
  await page.goto('./');
  await expect(page.locator('.pool')).toHaveText('Card pool: 76 packets, 343 cards, 11 tokens.');
  const res = await request.get('cards/9a13a622517019c3d4e853417b892942046f81637500f7e99bad2542224902bb.jpg');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/jpeg');
});

test('how a turn works: the help opens from the home screen and from the game menu', async ({ page }) => {
  await newGame(page, 3, ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], ['bb-waterbending', 'bb-allies', 'bb-spells']);
  await page.getByTestId('menu').click();
  await page.getByTestId('help-button').click();
  await expect(page.getByTestId('turn-help')).toContainText('Declare blockers');
  await expect(page.getByTestId('turn-help')).toContainText('nothing can block');
  await page.getByTestId('close-sheet').click();
  await expect(page.getByTestId('turn-help')).toHaveCount(0);
  await page.getByTestId('menu').click();
  await page.getByTestId('quit').click();
  await page.getByTestId('help-button').click();
  await expect(page.getByTestId('turn-help')).toContainText('Ending phase');
});
