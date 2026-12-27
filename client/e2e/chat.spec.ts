// The chat on fake services (D217, fakes.mjs): one path through each, to
// prove the browser reaches our real server code with only the outside
// faked. Local only: the deployed site has no fakes.
import { expect, test, type Page } from '@playwright/test';

test.skip(process.env.E2E_DEPLOYED === '1', 'deployed: no fakes there (D217)');

/** Opens the chat and returns its panel. */
async function openChat(page: Page) {
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const panel = page.getByRole('region', { name: "Chat with the bank's bot" });
  const ask = async (text: string) => {
    await panel.getByLabel('Your message').fill(text);
    await panel.getByRole('button', { name: 'Send', exact: true }).click();
  };
  return { panel, ask };
}

test('a visitor asks the FAQ bot', async ({ page }) => {
  await page.goto('/login');
  const { panel, ask } = await openChat(page);
  await ask('How long is a passcode valid?');
  await expect(panel.getByText('FAQ: How long is a passcode valid?')).toBeVisible();
});

test('logged in: the assistant reads the balance, takes a vote, and pays after a yes', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('sender@example.com');
  await page.getByLabel('Password').fill('e2e seed password only');
  await page.getByRole('button', { name: 'Log in' }).click();
  // The visitor's chat gives way to the user's: open it only after that.
  await expect(page).toHaveURL(/\/dashboard$/);
  const balance = page.getByText(/^₪[\d,]+\.\d{2}$/);
  await expect(balance).toBeVisible();
  const agorot = Number((await balance.textContent())?.replace(/\D/g, ''));
  const { panel, ask } = await openChat(page);

  await ask('What is my balance?');
  // The real tool ran: the page's own balance, in agorot (D4).
  await expect(panel.getByText(`Result: {"balanceAgorot":${agorot}}`)).toBeVisible();
  const thumb = panel.getByRole('button', { name: /^Helpful, answer 1: Result/ });
  await thumb.click(); // offered only on a traced answer (D145)
  await expect(thumb).toHaveAttribute('aria-pressed', 'true');

  await ask('Send ₪1.25 to receiver@example.com');
  const card = panel.getByRole('group', { name: 'Confirm the transfer' });
  await expect(card).toContainText('₪1.25 to receiver@example.com');
  await card.getByRole('button', { name: 'Confirm transfer' }).click();
  await expect(panel.getByText('Transfer sent')).toBeVisible();
  await expect(card).toBeHidden();
  await expect(page.getByRole('row').nth(1)).toContainText('-₪1.25'); // the open dashboard
});
