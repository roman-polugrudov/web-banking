// What the chat panel shows for each kind of answer (D138), a Claude that
// is down (503), a reload (D142) and a vote that fails (D145). The fake
// Claudes pick their reply by a word in the question (fakes.mjs).
import { expect, test } from '@playwright/test';
import { demo, localPage, openChat } from './bank.ts';

test.skip(process.env.E2E_DEPLOYED === '1', 'deployed: no fakes there (D217)');

for (const who of ['a visitor', 'a logged-in user'] as const) {
  test(`${who}: each kind of answer, Claude down, and a reload`, async ({ browser }) => {
    const visitor = who === 'a visitor';
    const page = visitor ? await localPage(browser) : await demo(browser);
    if (visitor) await page.goto('/login');
    let { panel, messages, ask } = await openChat(page);

    await ask('How long is a passcode valid?');
    const answer = `${visitor ? 'FAQ' : 'Assistant'}: How long is a passcode valid?`;
    await expect(messages.getByText(answer)).toBeVisible();
    await ask('What is the weather?');
    await expect(messages.getByText('Not about banking')).toBeVisible();
    await ask('Where is your parking?');
    await expect(messages.getByText("Not covered by the bank's rules")).toBeVisible();

    await ask('Is there an outage?');
    await expect(panel.getByRole('alert')).toContainText('Chat is unavailable right now.');
    // Not saved, so the text goes back in the box, to send again.
    await expect(panel.getByLabel('Your message')).toHaveValue('Is there an outage?');

    await page.reload();
    ({ panel, messages, ask } = await openChat(page));
    await expect(messages.getByText(answer)).toBeVisible();
    await expect(messages.getByText('Not about banking')).toBeVisible();
    await expect(messages.getByText("Not covered by the bank's rules")).toBeVisible();
    await expect(messages.getByText('Is there an outage?')).toHaveCount(0);
  });
}

test('a vote that fails: the answer stays, its thumb unpressed; the next try works', async ({ browser }) => {
  const page = await demo(browser);
  const { panel, messages, ask } = await openChat(page);
  await ask('Hello');
  const thumb = messages.getByRole('button', { name: /^Helpful, answer 1/ });
  await page.route('**/api/chat/votes', (route) => route.abort());
  await thumb.click();
  await expect(panel.getByRole('alert')).toContainText('Something went wrong on our side.');
  await expect(messages.getByText('Assistant: Hello')).toBeVisible();
  await expect(thumb).toHaveAttribute('aria-pressed', 'false');
  await page.unroute('**/api/chat/votes');
  await thumb.click();
  await expect(thumb).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('alert')).toHaveCount(0);
});
