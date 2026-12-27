// A video call with support (phase 11; D205-D211): the customer's page,
// the mailed link in support's own browser, and the hang-up that closes
// both. Only 8x8's script is fake: the token, the room, the mail's link
// and the `call:ended` push are our real server's.
import { expect, test, type Page } from '@playwright/test';
import { demo, localPage } from './bank.ts';
import { mailTo } from './mail.ts';

test.skip(process.env.E2E_DEPLOYED === '1', 'deployed: no fakes there (D217)');

/** In 8x8's place: shows what our page asked for, and lets the test send
 * Jitsi's events. A token's middle part is JSON in base64url. */
const SCRIPT = `
  window.JitsiMeetExternalAPI = class {
    constructor(domain, { roomName, jwt, parentNode }) {
      const { context } = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      this.box = document.createElement('p');
      this.box.textContent = 'FAKE CALL ' + roomName + ' as ' + context.user.name;
      parentNode.append(this.box);
      this.heard = {};
      window.fakeCall = this;
    }
    addListener(event, fn) { this.heard[event] = fn; }
    executeCommand(name) { if (name === 'hangup') this.heard.readyToClose?.(); }
    dispose() { this.box.remove(); }
  };`;
const fake8x8 = (page: Page) =>
  page.route('https://8x8.vc/**/external_api.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: SCRIPT }));

test('a customer calls, support joins from the mail and hangs up: both screens close', async ({ browser }) => {
  const customer = await demo(browser);
  await fake8x8(customer);
  await customer.getByRole('link', { name: 'Talk to support' }).click();
  await customer.getByLabel('What is it about?').selectOption('transfer');
  await customer.getByRole('button', { name: 'Talk to support' }).click();
  await expect(customer.getByText("We told support. They join if they're free.")).toBeVisible();
  const theirs = customer.getByText(/^FAKE CALL .* as Customer$/);
  const room = /CALL (\S+) as/.exec((await theirs.textContent()) ?? '')?.[1];
  expect(room).toBeTruthy();

  const { link = '', topic } = await mailTo('support@example.com');
  expect(topic).toBe('transfer');
  const support = await localPage(browser);
  await fake8x8(support);
  await support.goto(link);
  await support.getByRole('button', { name: 'Join' }).click();
  await expect(support.getByText(`FAKE CALL ${room} as Support`)).toBeVisible(); // the same room

  // The link is used: another browser can't join with it (D205).
  const stranger = await localPage(browser);
  await stranger.goto(link);
  await stranger.getByRole('button', { name: 'Join' }).click();
  await expect(stranger.getByText('This link was already used or has ended.')).toBeVisible();

  // Jitsi tells the customer's page who came in.
  type Fake = { fakeCall: { heard: Record<string, (who: object) => void> } };
  await customer.evaluate(() =>
    (globalThis as unknown as Fake).fakeCall.heard.participantJoined?.({ displayName: 'Support' }));
  await expect(customer.getByText(/We told support/)).toBeHidden();

  await support.getByRole('button', { name: 'Close the call for both' }).click();
  await expect(support.getByText(/You closed the call/)).toBeVisible();
  await expect(customer.getByText(/This session is closed/)).toBeVisible(); // the push
  await expect(theirs).toBeHidden();
});
