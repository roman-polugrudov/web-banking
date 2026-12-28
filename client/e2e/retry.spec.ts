// D64 on the real API: a payment whose answer was lost is paid once, also
// when another amount was tried in between (the 2026-12-28 audit).
import { expect, test } from '@playwright/test';
import { agorot, balanceOn, demo } from './bank.ts';

test.skip(process.env.E2E_DEPLOYED === '1', 'deployed: one flow only (D113)');

test('a lost answer, another amount, then the first one again: paid once', async ({ browser }) => {
  const page = await demo(browser);
  const before = agorot(await balanceOn(page).textContent());
  await page.getByRole('link', { name: 'Send money' }).click();
  const send = async (amount: string) => {
    await page.getByLabel('Amount (₪)').fill(amount);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
  };
  // The server pays; the browser never hears of it.
  let reached = 0;
  await page.route('**/api/transfers', async (route) => {
    reached = (await route.fetch()).status();
    await route.abort();
  }, { times: 1 });
  await send('1.25');
  await expect(page.getByRole('alert')).toContainText('Something went wrong on our side.');
  expect(reached).toBe(201);
  await send('99999999');
  await expect(page.getByText('The amount is more than your balance.')).toBeVisible();
  await send('1.25');
  await expect(page.getByText('Transfer done')).toBeVisible();

  await page.getByRole('link', { name: 'Back to dashboard' }).click();
  await expect(page.getByRole('row').filter({ hasText: '-₪1.25' })).toHaveCount(1);
  expect(agorot(await balanceOn(page).textContent())).toBe(before - 125);
});
