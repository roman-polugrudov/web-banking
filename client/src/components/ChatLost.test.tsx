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

  it.each<[string, string, string, object]>([
    ['a masked copy', 'Am I a@b.co?', 'Am I [email]?', {}],
    ['a transfer card, lost with the answer', 'Pay Dana', 'Pay Dana', { kind: 'confirm' }],
  ])('%s: shown, the text stays, and the user decides', async (_name, text, copy, more) => {
    const { posts } = await ask(text, ['lost', saved(['1', 'Hi'], ['3', copy, more]), answered]);
    expect(screen.getByText('Answer 3')).toBeTruthy();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect((await box()).value).toBe(text);
    press(); // the second press sends it, with no more reads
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
});
