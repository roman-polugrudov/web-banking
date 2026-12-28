// Rows 6a and 6b in Chrome, promised at phase 13's kickoff (K2, D217) and
// found missing by the phase-end audit. Local only: the login is a seed's,
// and a sign-up needs the fake mailer.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { balanceOn, localPage } from './bank.ts';
import { mailTo } from './mail.ts';

test.skip(process.env.E2E_DEPLOYED === '1', 'local only: seeds and the fake mailer');

test('the access token is gone: the page renews the login by itself (6a)', async ({ browser }) => {
  const page = await localPage(browser);
  await page.goto('/login');
  await page.getByLabel('Email').fill('receiver@example.com');
  await page.getByLabel('Password').fill('e2e seed password only');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(balanceOn(page)).toBeVisible();

  // What 15 minutes do: the browser drops the expired cookie.
  await page.context().clearCookies({ name: 'access_token' });
  const renewed = page.waitForResponse((res) => res.url().endsWith('/api/auth/refresh'));
  await page.reload();
  expect((await renewed).ok()).toBe(true);
  await expect(balanceOn(page)).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
  const names = (await page.context().cookies()).map((cookie) => cookie.name);
  expect(names).toContain('access_token');
});

test('a new passcode within 60 s: a countdown, and no second mail (6b)', async ({ browser }) => {
  const page = await localPage(browser);
  const email = `e2e-resend-${Date.now()}@example.com`;
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('a long e2e password');
  await page.getByLabel('Phone').fill('+972501234567');
  await page.getByRole('button', { name: 'Create account' }).click();
  await mailTo(email);

  await page.getByRole('button', { name: 'Send a new passcode' }).click();
  await expect(page.getByRole('button', { name: /^Send a new passcode \(\d+ s\)$/ })).toBeDisabled();
  const file = fileURLToPath(new URL('./dist/mails.jsonl', import.meta.url));
  const mails = readFileSync(file, 'utf8').split('\n').filter((line) => line.includes(email));
  expect(mails).toHaveLength(1);
});
