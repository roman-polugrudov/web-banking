// The chat panel's votes (D145, D160): thumbs on answers, logged in only.
// Run once (D109):
//   npx vitest run --config vitest.pages.config.ts src/components/ChatVotes.test.tsx
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Asker } from '../api/chat';
import { type Answer, fakeFetch } from '../test-utils';
import { ChatPanel } from './ChatPanel';

afterEach(cleanup);

const at = '2100-01-01T12:00:00.000Z';
// Two exchanges: the first answer voted up; the second takes no vote (no
// trace, so the server would refuse it: review 2, M1).
const saved: Answer = {
  status: 200,
  body: {
    turns: [
      { id: 'q1', role: 'user', content: 'Hi', createdAt: at },
      { id: 'a1', role: 'assistant', content: 'Hello.', kind: 'answered', votable: true, vote: 'up', createdAt: at },
      { id: 'q2', role: 'user', content: 'And?', createdAt: at },
      { id: 'a2', role: 'assistant', content: 'Nothing.', kind: 'answered', votable: false, createdAt: at },
    ],
  },
};

function open(asker: Asker, answers: Answer[]) {
  const calls = fakeFetch(answers);
  render(<ChatPanel asker={asker} onSessionEnded={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  return calls;
}

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('ChatPanel votes', () => {
  it('logged in: the saved vote shows; a new one is sent and then shown', async () => {
    const calls = open('account', [saved, { status: 204 }]);
    await screen.findByText('Hello.');
    // One pair: not on the questions, nor on the answer that takes no vote.
    expect(screen.getAllByRole('button', { name: 'Helpful, answer 1: Hello.' })).toHaveLength(1);
    expect(pressed('Helpful, answer 1: Hello.')).toBe('true');
    expect(pressed('Not helpful, answer 1: Hello.')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Not helpful, answer 1: Hello.' }));
    await waitFor(() => expect(pressed('Not helpful, answer 1: Hello.')).toBe('true'));
    expect(pressed('Helpful, answer 1: Hello.')).toBe('false');
    expect(calls[1]?.url).toBe('/api/chat/votes');
    expect(calls[1]?.init.method).toBe('POST');
    expect(JSON.parse(String(calls[1]?.init.body))).toEqual({ answerId: 'a1', vote: 'down' });
  });

  it('one vote at a time; the pressed thumb sends nothing (review 2, M2)', async () => {
    const calls = open('account', [saved, { status: 204 }]);
    await screen.findByText('Hello.');
    fireEvent.click(screen.getByRole('button', { name: 'Helpful, answer 1: Hello.' })); // already up
    fireEvent.click(screen.getByRole('button', { name: 'Not helpful, answer 1: Hello.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not helpful, answer 1: Hello.' })); // a double click
    await waitFor(() => expect(pressed('Not helpful, answer 1: Hello.')).toBe('true'));
    expect(calls.map((c) => c.init.method ?? 'GET')).toEqual(['GET', 'POST']);
  });

  it('a visitor sees no thumbs (the route needs a login)', async () => {
    open('visitor', [saved]);
    await screen.findByText('Hello.');
    expect(screen.queryByRole('button', { name: 'Helpful, answer 1: Hello.' })).toBeNull();
  });

  it('a refused vote keeps the old one and shows why', async () => {
    const notFound: Answer = { status: 404, body: { code: 'ANSWER_NOT_FOUND', message: 'x' } };
    open('demo', [saved, notFound]);
    await screen.findByText('Hello.');
    fireEvent.click(screen.getByRole('button', { name: 'Not helpful, answer 1: Hello.' }));
    expect(await screen.findByText(/takes no vote/)).toBeTruthy();
    expect(pressed('Helpful, answer 1: Hello.')).toBe('true');
    expect(pressed('Not helpful, answer 1: Hello.')).toBe('false');
  });

  it('each thumb is named by the start of its answer, cut at a word', async () => {
    const long = 'A passcode is valid for 5 minutes, and then you ask for a new one.';
    const turns = [
      { id: 'a1', role: 'assistant', content: 'Hello.', kind: 'answered', votable: true, createdAt: at },
      { id: 'a2', role: 'assistant', content: long, kind: 'answered', votable: true, createdAt: at },
    ];
    open('account', [{ status: 200, body: { turns } }]);
    await screen.findByText(long);
    const names = screen.getAllByRole('button', { name: /helpful/i }).map((b) => b.getAttribute('aria-label'));
    const cut = 'A passcode is valid for 5 minutes, and…';
    expect(names).toEqual(['Helpful, answer 1: Hello.', 'Not helpful, answer 1: Hello.', `Helpful, answer 2: ${cut}`, `Not helpful, answer 2: ${cut}`]);
  });

  it('an answer the server no longer keeps (over 20 turns) loses its thumbs', async () => {
    const turns = Array.from({ length: 10 }, (_, i) => [
      { id: `q${i}`, role: 'user', content: `Question ${i}`, createdAt: at },
      { id: `a${i}`, role: 'assistant', content: `Answer ${i}`, kind: 'answered', votable: true, createdAt: at },
    ]).flat();
    const next: Answer = { status: 200, body: { id: 'a10', kind: 'answered', answer: 'Answer 10', votable: true } };
    open('account', [{ status: 200, body: { turns } }, next]);
    await screen.findByText('Answer 0');
    expect(screen.getByRole('button', { name: 'Helpful, answer 1: Answer 0' })).toBeTruthy(); // the 20th still counts
    fireEvent.change(screen.getByLabelText('Your message'), { target: { value: 'One more' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Answer 10');
    expect(screen.getByText('Answer 0')).toBeTruthy(); // still there to read
    expect(screen.queryByRole('button', { name: 'Helpful, answer 1: Answer 0' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Helpful, answer 2: Answer 1' })).toBeTruthy();
  });
});
