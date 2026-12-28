// A yes that paid, but whose answer was lost: the chat must still say so,
// or the user takes it for cancelled and pays again (D215).
//   npx vitest run --config vitest.pages.config.ts src/components/ChatYesLost.test.tsx
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Answer, fakeFetch } from '../test-utils';
import { ChatPanel } from './ChatPanel';

const onSent = vi.fn();
beforeEach(() => onSent.mockClear());
afterEach(cleanup);

const ok = (body: object): Answer => ({ status: 200, body });
const card = { confirmationId: 'c1', toEmail: 'ben@example.com', amountAgorot: 1050, expiresAt: '2100-01-01T12:05:00.000Z' };
const proposed = ok({ id: '9', kind: 'confirm', answer: 'Send ₪10.50?', votable: false, confirmation: card });
const down: Answer = { status: 503, body: { code: 'CHAT_UNAVAILABLE', message: 'x' } };
const hello = (id: string, more = {}) => ok({ id, kind: 'answered', answer: `Hello ${id}`, votable: false, ...more });
/** The saved chat: the paid yes, then Hello 14. */
const saved = (more = {}) => ok({ turns: [
  { id: '1', role: 'user', content: 'Yes, send it.', createdAt: '' },
  { id: '2', role: 'assistant', content: 'Done.', kind: 'answered', createdAt: '', transfer: { status: 'sent' } },
  { id: '3', role: 'user', content: 'Hi', createdAt: '' },
  { id: '14', role: 'assistant', content: 'Hello 14', kind: 'answered', createdAt: '', ...more },
] });

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const box = () => screen.getByLabelText('Your message') as HTMLTextAreaElement;
const ask = (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  press('Send');
};
const ready = () => vi.waitFor(() => expect(screen.queryByText(/The bot is answering/)).toBeNull(), 5_000);

/** A yes to the card, which ends in `end`; then the message "Hi". */
async function lostYes(end: Answer | 'lost', after: (Answer | Promise<Answer>)[]) {
  const calls = fakeFetch([ok({ turns: [] }), proposed, end, ...after]);
  render(<ChatPanel asker="account" onTransferSent={onSent} />);
  press('Chat');
  await screen.findByLabelText('Your message');
  ask('Send Ben ₪10.50');
  await screen.findByRole('group', { name: 'Confirm the transfer' });
  press('Confirm transfer');
  await screen.findByRole('alert');
  ask('Hi');
  return calls;
}

describe('a yes that paid but was not answered, then a message', () => {
  it.each<[string, Answer | 'lost']>([
    ['the connection dropped', 'lost'],
    ['a 503', down],
  ])('%s: the chat says sent, read once', async (_name, end) => {
    const calls = await lostYes(end, [hello('14'), saved(), hello('15')]);
    expect(await screen.findByText('Transfer sent')).toBeTruthy();
    expect(screen.getAllByText('Hello 14')).toHaveLength(1);
    await ready();
    ask('Bye');
    expect(await screen.findByText('Hello 15')).toBeTruthy();
    expect(calls).toHaveLength(6);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('the lost answer had proposed a second card, which the message cancels: the first still says sent', async () => {
    const cancelled = { transfer: { status: 'cancelled' } };
    await lostYes('lost', [hello('14', cancelled), saved(cancelled)]);
    expect(await screen.findByText('Transfer sent')).toBeTruthy();
    expect(screen.getByText('Transfer cancelled: nothing was sent')).toBeTruthy();
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('the saved chat cannot be read either: the next message reads it again', async () => {
    await lostYes('lost', [hello('14'), { status: 500 }, hello('15'), saved()]);
    expect(await screen.findByText('Hello 14')).toBeTruthy();
    await ready();
    expect(onSent).not.toHaveBeenCalled();
    ask('Bye');
    expect(await screen.findByText('Transfer sent')).toBeTruthy();
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('the reply says sent but was not saved: it stays on the screen', async () => {
    await lostYes(down, [hello('14', { transfer: { status: 'sent' } }), ok({ turns: [] })]);
    await screen.findByText('Hello 14');
    await ready();
    expect(screen.getByText('Transfer sent')).toBeTruthy();
    expect(screen.getAllByText('Hello 14')).toHaveLength(1);
    expect(onSent).toHaveBeenCalledTimes(1);
  });

  it('a second card is paid before the first one\'s end is known: the next message still tells it', async () => {
    const second = { ...card, confirmationId: 'c2' };
    const paid = ok({ id: '20', kind: 'answered', answer: 'Paid.', votable: false, transfer: { status: 'sent' } });
    const calls = await lostYes('lost', [hello('14', { confirmation: second }), { status: 500 }, down, paid, hello('15'), saved()]);
    await screen.findByText('Hello 14');
    await ready();
    press('Confirm transfer');
    await screen.findByRole('alert');
    press('Confirm transfer');
    await screen.findByText('Paid.');
    expect(onSent).toHaveBeenCalledTimes(1);
    ask('Bye');
    await vi.waitFor(() => expect(onSent).toHaveBeenCalledTimes(2), 5_000);
    expect(calls).toHaveLength(9);
  });

  it('no message goes while the saved chat is read', async () => {
    let arrive = (_: Answer) => {};
    const calls = await lostYes('lost', [hello('14'), new Promise<Answer>((done) => (arrive = done))]);
    await vi.waitFor(() => expect(calls).toHaveLength(5), 5_000);
    ask('Bye');
    expect(calls).toHaveLength(5);
    expect(screen.getAllByText('Hi')).toHaveLength(1);
    arrive(saved());
    expect(await screen.findByText('Transfer sent')).toBeTruthy();
  });
});
