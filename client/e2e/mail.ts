// The mails the E2E's API "sent" (fakes.mjs): one JSON line each.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';

const FILE = fileURLToPath(new URL('./dist/mails.jsonl', import.meta.url));
export interface SentMail {
  to: string;
  code?: string;
  topic?: string;
  link?: string;
}

/** The newest mail to `to`; waits for it, since the page may show its next
 * step a moment before. */
export async function mailTo(to: string): Promise<SentMail> {
  const newest = () =>
    readFileSync(FILE, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as SentMail)
      .filter((mail) => mail.to === to)
      .at(-1);
  await expect.poll(newest, { message: `a mail to ${to}` }).toBeDefined();
  return newest() as SentMail;
}
