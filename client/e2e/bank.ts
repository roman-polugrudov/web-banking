// What the browser tests of phases 8-11 share: a new demo account per
// test, so no test reads another one's chat or balance, and the chat.
import { type Browser, expect, type Page } from '@playwright/test';

/** "₪1,234.50" -> 123450: digits only, no float (D4). */
export const agorot = (text: string | null) => Number((text ?? '').replace(/[^\d]/g, ''));

/** The balance: the only amount with no sign in front. */
export const balanceOn = (page: Page) => page.getByText(/^₪[\d,]+\.\d{2}$/);

/** A page in its own browser profile that can reach this computer only:
 * the tests must not touch 8x8, Anthropic or Langfuse (D217). */
export async function localPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  const outside = ({ hostname }: URL) => hostname !== 'localhost';
  await context.route(outside, (route) => route.abort());
  await context.routeWebSocket(outside, (socket) => socket.close()); // `route` doesn't see these
  return context.newPage();
}

/** A new demo account's dashboard (D125). */
export async function demo(browser: Browser): Promise<Page> {
  const page = await localPage(browser);
  await page.goto('/login');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(balanceOn(page)).toBeVisible();
  return page;
}

/** Opens the chat; `ask` sends a message. */
export async function openChat(page: Page) {
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const panel = page.getByRole('region', { name: "Chat with the bank's bot" });
  const messages = panel.getByRole('log', { name: 'Messages' });
  const ask = async (text: string) => {
    await panel.getByLabel('Your message').fill(text);
    await panel.getByRole('button', { name: 'Send', exact: true }).click();
  };
  return { panel, messages, ask };
}
