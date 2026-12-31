// After a message whose answer was lost (D218; its cases: ChatLost.test.tsx):
// when the panel stops looking for it, and when it must not send it again.
//   npx vitest run --config vitest.pages.config.ts src/components/ChatResend.test.tsx
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { type Answer, fakeFetch } from '../test-utils';
import { ChatPanel } from './ChatPanel';

afterEach(cleanup);

/** The saved chat: it never held the lost message. */
const old: Answer = { status: 200, body: { turns: [{ id: '1', role: 'user', content: 'Hi', createdAt: '' }] } };
const answered = (id: string): Answer => ({ status: 200, body: { id, kind: 'answered', answer: `Answer ${id}` } });

const box = () => screen.findByLabelText('Your message');
const press = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));
const ready = () => waitFor(() => expect(screen.queryByText(/The bot is answering/)).toBeNull());

/** Opens the chat and sends "Is it?", whose answer is lost. */
async function loseOne(after: (Answer | 'lost' | Promise<Answer>)[]) {
  const calls = fakeFetch([old, 'lost', ...after]);
  render(<ChatPanel asker="account" />);
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  fireEvent.change(await box(), { target: { value: 'Is it?' } });
  press();
  await ready();
  const posts = () => calls.filter((c) => c.init.method === 'POST').length;
  return { posts, reads: () => calls.length - posts() };
}

it('once it is answered, it is forgotten: the next message reads no saved chat', async () => {
  const { posts, reads } = await loseOne([old, old, answered('2'), answered('3')]);
  press();
  await screen.findByText('Answer 2');
  await ready();
  expect(reads()).toBe(3); // on opening, after the loss, before the second try
  fireEvent.change(await box(), { target: { value: 'And now?' } });
  press();
  await waitFor(() => expect(posts()).toBe(3));
  expect(reads()).toBe(3);
});

it('the panel goes while the saved chat is read: the message is not sent again', async () => {
  let arrive = (_: Answer) => {};
  const read = new Promise<Answer>((done) => (arrive = done));
  const { posts, reads } = await loseOne(['lost', read, answered('2')]);
  press();
  await waitFor(() => expect(reads()).toBe(3));
  cleanup(); // another account logged in: this panel is gone
  arrive(old);
  await new Promise((go) => setTimeout(go, 50)); // time for a wrong second send
  expect(posts()).toBe(1);
});
