// The assistant's transfer card (phase 9; D173, D177, D215): money moves
// once after a yes, and never without one. The balance and the table are
// the bank's own page, read again from the server.
import { expect, test, type Page } from '@playwright/test';
import { agorot, balanceOn, demo, openChat } from './bank.ts';

test.skip(process.env.E2E_DEPLOYED === '1', 'deployed: no fakes there (D217)');

/** A demo account that asked to send ₪1.25 and sees the card. */
async function carded(page: Page) {
  const before = agorot(await balanceOn(page).textContent());
  const chat = await openChat(page);
  const card = chat.panel.getByRole('group', { name: 'Confirm the transfer' });
  await chat.ask('Send ₪1.25 to demo-receiver@example.com');
  await expect(card).toContainText('₪1.25 to demo-receiver@example.com');
  /** The server's own numbers: the balance moved by `moved` agorot, in
   * `rows` transfers of ₪1.25. */
  const moved = async (by: number, rows: number) => {
    await page.reload();
    await expect(balanceOn(page)).toBeVisible();
    expect(agorot(await balanceOn(page).textContent())).toBe(before - by);
    await expect(page.getByRole('row').filter({ hasText: '-₪1.25' })).toHaveCount(rows);
  };
  return { ...chat, card, moved };
}

test('yes, and its answer is lost on the way: the same yes again says sent, and pays once', async ({ browser }) => {
  const page = await demo(browser);
  const { panel, messages, card, moved } = await carded(page);
  // The server gets the yes and pays; the browser never hears of it.
  let reached = 0;
  await page.route('**/api/chat/confirmations', async (route) => {
    reached = (await route.fetch()).status();
    await route.abort();
  }, { times: 1 });
  const yes = card.getByRole('button', { name: 'Confirm transfer' });
  await yes.click();
  await expect(panel.getByRole('alert')).toContainText('Something went wrong on our side.');
  expect(reached).toBe(200);
  await yes.click();
  await expect(messages.getByText('Transfer sent', { exact: true })).toBeVisible();
  await expect(card).toBeHidden();
  // The saved outcome, not a 404 that the page recovers from (D215).
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await moved(125, 1);
});

test('no: the card goes, and nothing moves', async ({ browser }) => {
  const { messages, card, moved } = await carded(await demo(browser));
  await card.getByRole('button', { name: 'Cancel transfer' }).click();
  await expect(messages.getByText('Transfer cancelled: nothing was sent')).toBeVisible();
  await expect(card).toBeHidden();
  await moved(0, 0);
});

test('a new message cancels the waiting card, and nothing moves', async ({ browser }) => {
  const { messages, ask, card, moved } = await carded(await demo(browser));
  await ask('Never mind. Hello');
  await expect(messages.getByText('Transfer cancelled: nothing was sent')).toBeVisible();
  await expect(card).toBeHidden();
  await moved(0, 0);
});
