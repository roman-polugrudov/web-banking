// A payment nobody knows the end of goes again with its own key, so money
// moves once (D64). Run once (D109):
//   npx vitest run --config vitest.pages.config.ts src/pages/TransferRetry.test.tsx
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Call, DONE, OOPS, body, click, fail, key, open, send, type } from '../test-transfer';
import { type Answer, fakeFetch } from '../test-utils';

afterEach(cleanup);

describe('Money Transfer: the key of an unsure payment', () => {
  it('500: Retry resends the same key and body (D64); an edited form gets a new key', async () => {
    const calls = await open([fail(500, 'INTERNAL_ERROR'), fail(500, 'INTERNAL_ERROR'), DONE]);
    send();
    expect(await screen.findByText(OOPS)).toBeTruthy();
    click('Retry');
    await vi.waitFor(() => expect(calls).toHaveLength(3), 5_000);
    expect(key(calls[2])).toBe(key(calls[1]));
    expect(body(calls[2])).toEqual(body(calls[1]));
    // Wait for Retry's 500 to land: until then the form is disabled.
    const sendButton = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    await vi.waitFor(() => expect(sendButton.disabled).toBe(false), 5_000);
    type('Amount (₪)', '11');
    // Retry would resend the old body: gone while the form differs (audit 3).
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    click('Send');
    expect(await screen.findByText('Transfer done')).toBeTruthy();
    expect(key(calls[3])).not.toBe(key(calls[1]));
    expect(body(calls[3]).amountAgorot).toBe(1100);
  });

  it.each<[string, Answer]>([
    ['refused', fail(422, 'INSUFFICIENT_FUNDS')],
    ['unsure too', fail(500, 'INTERNAL_ERROR')],
    ['paid', DONE],
  ])('500, another amount (%s), then the first one again: its own key, once (D64)', async (_name, other) => {
    const calls = await open([fail(500, 'INTERNAL_ERROR'), other, DONE, DONE]);
    /** Sends `amount` as request `n`, and waits until the form is free. */
    const sent = async (n: number, amount: string) => {
      if (screen.queryByText('Transfer done')) click('Send another');
      send('receiver@example.com', amount);
      await vi.waitFor(() => {
        const next = screen.getByRole('button', { name: /^Send( another)?$/ }) as HTMLButtonElement;
        expect([calls.length, next.disabled]).toEqual([n + 1, false]);
      }, 5_000);
      return key(calls[n]);
    };
    const first = await sent(1, '10.50');
    expect(await sent(2, '11')).not.toBe(first);
    expect(await sent(3, '10.50')).toBe(first); // it may have been paid
    expect(await sent(4, '10.50')).not.toBe(first); // now known: a new transfer
  });

  it('the same email in other letters or with spaces is the same payment (D62)', async () => {
    const calls = await open([fail(500, 'INTERNAL_ERROR'), DONE]);
    send('Receiver@Example.com');
    expect(await screen.findByText(OOPS)).toBeTruthy();
    send(' receiver@example.com');
    expect(await screen.findByText('Transfer done')).toBeTruthy();
    expect(key(calls[2])).toBe(key(calls[1]));
    expect(body(calls[2])).toEqual(body(calls[1])); // as it was sent first
  });

  it('no answer at all, then Send with the same form: the same key, so no double transfer', async () => {
    await open([]);
    const lost: Call[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      lost.push({ init });
      throw new TypeError('offline');
    });
    send();
    expect(await screen.findByText(OOPS)).toBeTruthy();
    const calls = fakeFetch([DONE]);
    click('Send');
    expect(await screen.findByText('Transfer done')).toBeTruthy();
    expect(key(calls[0])).toBe(key(lost[0]));
  });
});
