// A message whose answer never came (D218): the server may have saved it,
// so the panel reads the saved chat before it sends the message again.
//   npx vitest run --config vitest.pages.config.ts src/components/ChatLost.test.tsx
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answer, fakeFetch } from '../test-utils';
import { ChatPanel } from './ChatPanel';

afterEach(cleanup);

/** The saved chat: a question and its answer, once per [id, question]. */
const saved = (...pairs: [id: string, question: string, more?: object][]): Answer => ({
  status: 200,
  body: {
    turns: pairs.flatMap(([id, content, more]) => [
      { id: `q${id}`, role: 'user', content, createdAt: '' },
      { id, role: 'assistant', content: `Answer ${id}`, kind: 'answered', createdAt: '', ...more },
    ]),
  },
});
const answered: Answer = { status: 200, body: { id: '2', kind: 'answered', answer: 'Answer 2' } };
const busy: Answer = { status: 409, body: { code: 'THREAD_BUSY', message: 'x' } };
const NOTE = /may already be answered above/;
const onTransferSent = vi.fn();

const box = () => screen.findByLabelText('Your message') as Promise<HTMLTextAreaElement>;
const press = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));
const ready = () => waitFor(() => expect(screen.queryByText(/The bot is answering/)).toBeNull());

/** Opens the chat (one saved pair), sends `text`, and waits for its end. */
async function ask(text: string, answers: (Answer | 'lost')[]) {
  const calls = fakeFetch([saved(['1', 'Hi']), ...answers]);
  render(<ChatPanel asker="account" onTransferSent={onTransferSent} />);
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  fireEvent.change(await box(), { target: { value: text } });
  press();
  await ready();
  return { posts: () => calls.filter((c) => c.init.method === 'POST').length };
}

describe('a message whose answer was lost', () => {
  it.each<[string, Answer | 'lost']>([
    ['the connection dropped', 'lost'],
    ['a bare 500', { status: 500 }],
  ])('%s, but it was saved: its answer shows, and the box is empty', async (_name, end) => {
    const { posts } = await ask('Is it?', [end, saved(['1', 'Hi'], ['2', 'Is it?'])]);
    expect(screen.getByText('Answer 2')).toBeTruthy();
    expect((await box()).value).toBe('');
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    expect(posts()).toBe(1);
  });

  it('still offline: Send reads the saved chat first, and sends nothing twice', async () => {
    const { posts } = await ask('Is it?', ['lost', 'lost', 'lost', saved(['1', 'Hi'], ['2', 'Is it?'])]);
    expect(screen.getByText(/Something went wrong/)).toBeTruthy();
    press(); // the read fails: nothing is sent
    await ready();
    expect((await box()).value).toBe('Is it?');
    press();
    expect(await screen.findByText('Answer 2')).toBeTruthy();
    expect((await box()).value).toBe('');
    expect(posts()).toBe(1);
  });

  it('never saved: Send sends it; while the first still runs (409), it checks again', async () => {
    const old = saved(['1', 'Hi']);
    const { posts } = await ask('Is it?', ['lost', old, old, busy, old, answered]);
    press();
    expect(await screen.findByText(/still being answered/)).toBeTruthy();
    press();
    expect(await screen.findByText('Answer 2')).toBeTruthy();
    expect(posts()).toBe(3);
  });

  it.each<[string, string, string, object, number]>([
    // Only a guess, so the next Send reads once more.
    ['a masked copy', 'Am I a@b.co?', 'Am I [email]?', {}, 1],
    ['a transfer card, lost with the answer', 'Pay Dana', 'Pay Dana', { kind: 'confirm' }, 0],
  ])('%s: shown, the text stays, and the user decides', async (_name, text, copy, more, reads) => {
    const now = saved(['1', 'Hi'], ['3', copy, more]);
    const { posts } = await ask(text, ['lost', now, ...Array<Answer>(reads).fill(now), answered]);
    expect(screen.getByText('Answer 3')).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect((await box()).value).toBe(text);
    press(); // the second press sends it: nothing newer was saved
    expect(await screen.findByText('Answer 2')).toBeTruthy();
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(posts()).toBe(2);
  });

  it('another text typed since: the old answer shows, and the new text is sent', async () => {
    const paid = { transfer: { status: 'sent' } };
    const { posts } = await ask('Is it?', ['lost', 'lost', saved(['1', 'Hi'], ['3', 'Is it?', paid]), answered]);
    fireEvent.change(await box(), { target: { value: 'And now?' } });
    press();
    expect(await screen.findByText('Answer 2')).toBeTruthy();
    expect(screen.getByText('Answer 3')).toBeTruthy();
    expect(onTransferSent).toHaveBeenCalledTimes(1); // money moved: the pages reload
    expect(posts()).toBe(2);
  });

  it.each([
    ['', 'Is it?', 'Is it?'],
    [' (masked)', 'Is a@b.co ok?', 'Is [email] ok?'],
  ])("two lost in a row%s: the first one's answer is never taken for the second's", async (_name, text, copy) => {
    const first = saved(['1', 'Hi'], ['3', copy]);
    const { posts } = await ask(text, ['lost', 'lost', first, 'lost', first, saved(['1', 'Hi'], ['3', copy], ['4', 'And now?'])]);
    fireEvent.change(await box(), { target: { value: 'And now?' } });
    press(); // shows the first answer, sends the new text, and loses that too
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    expect(screen.queryByText(NOTE)).toBeNull();
    press();
    expect(await screen.findByText('Answer 4')).toBeTruthy();
    expect((await box()).value).toBe('');
    expect(posts()).toBe(2);
  });

  it("a lost yes to a card, then a lost message: the yes's payment counts, its answer is not the message's", async () => {
    const card = { confirmationId: 'c1', toEmail: 'b@example.com', amountAgorot: 100, expiresAt: '2100-01-01T00:00:00Z' };
    const propose: Answer = { status: 200, body: { id: '2', kind: 'confirm', answer: 'Answer 2', confirmation: card } };
    const paid = ['3', 'Yes, send it.', { transfer: { status: 'sent' } }] as [string, string, object];
    const upTo2: [string, string][] = [['1', 'Hi'], ['2', 'Pay b']];
    const { posts } = await ask('Pay b', [propose, 'lost', 'lost', saved(...upTo2, paid), saved(...upTo2, paid, ['4', 'Is it?'])]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm transfer' }));
    await screen.findByText(/Something went wrong/);
    onTransferSent.mockClear();
    fireEvent.change(await box(), { target: { value: 'Is it?' } });
    press();
    expect(await screen.findByText('Transfer sent')).toBeTruthy();
    await ready();
    expect(onTransferSent).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(NOTE)).toBeNull();
    expect((await box()).value).toBe('Is it?'); // not answered yet
    press();
    expect(await screen.findByText('Answer 4')).toBeTruthy();
    expect((await box()).value).toBe('');
    expect(posts()).toBe(3); // the proposal, the yes, the message once
  });

  it('its answer came in through a 404 on the card: Send still knows it was answered', async () => {
    const card = { confirmationId: 'c1', toEmail: 'b@example.com', amountAgorot: 100, expiresAt: '2100-01-01T00:00:00Z' };
    const propose: Answer = { status: 200, body: { id: '2', kind: 'confirm', answer: 'Answer 2', confirmation: card } };
    const gone: Answer = { status: 404, body: { code: 'CONFIRMATION_NOT_FOUND', message: 'x' } };
    const before = saved(['1', 'Hi'], ['2', 'Pay b']);
    const after = saved(['1', 'Hi'], ['2', 'Pay b'], ['3', 'Is it?']);
    const { posts } = await ask('Pay b', [propose, 'lost', before, gone, after, after]);
    fireEvent.change(await box(), { target: { value: 'Is it?' } });
    press();
    await screen.findByText(/Something went wrong/);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm transfer' }));
    expect(await screen.findByText('Answer 3')).toBeTruthy();
    await waitFor(async () => expect((await box()).readOnly).toBe(false));
    press();
    await waitFor(async () => expect((await box()).value).toBe(''));
    await ready();
    expect(posts()).toBe(3); // the proposal, the message once, the yes
  });
});
