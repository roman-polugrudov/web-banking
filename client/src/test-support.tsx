// What the tests of a call with support share: the page, opened in a call.
// Each test file mocks 8x8's script and the notices itself (test-calls.tsx).
import { act, fireEvent, screen } from '@testing-library/react';
import { Route } from 'react-router';
import { expect, vi } from 'vitest';
import { RequireLogin } from './auth/RequireLogin';
import { Support } from './pages/Support';
import { CALL, jitsi } from './test-calls';
import { type Answer, fakeFetch, renderAt } from './test-utils';

const ACCOUNT: Answer = {
  status: 200,
  body: { email: 'dana@example.com', phone: '+972501234567', balanceAgorot: 0, transactions: [], demo: true },
};
export const button = () => screen.getByRole('button', { name: 'Talk to support' }) as HTMLButtonElement;
export const pick = (value: string) =>
  fireEvent.change(screen.getByLabelText('What is it about?'), { target: { value } });

export async function open(answers: Answer[]) {
  const calls = fakeFetch([ACCOUNT, ...answers]); // the guard asks first
  renderAt('/support', (
    <>
      <Route path="/support" element={<RequireLogin><Support /></RequireLogin>} />
      <Route path="/login" element={<p>LOGIN</p>} />
    </>
  ));
  await screen.findByLabelText('What is it about?');
  return calls;
}
export async function inCall(answers: Answer[] = []) {
  const calls = await open([CALL, ...answers]);
  pick('assistant');
  fireEvent.click(button());
  await vi.waitFor(() => expect(jitsi.opened).toHaveLength(1), 5_000);
  return calls;
}

export const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
/** Runs `steps` in a second call, opened under fake timers; `first` runs
 * in the call before it. */
export async function timed(steps: () => Promise<void>, second: Answer = CALL, first = () => {}) {
  await inCall([second]);
  first();
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Leave the call' }));
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    await wait(0); // the answer arrives
    await steps();
  } finally {
    vi.useRealTimers();
  }
}
