// What the Money Transfer tests share: the page behind its login, its form,
// and what each request carried.
import { fireEvent, screen } from '@testing-library/react';
import { Route } from 'react-router';
import { RequireLogin } from './auth/RequireLogin';
import { Transfer } from './pages/Transfer';
import { type Answer, fakeFetch, renderAt } from './test-utils';

const routes = (
  <>
    <Route path="/transfer" element={<RequireLogin><Transfer /></RequireLogin>} />
    <Route path="/dashboard" element={<p>DASHBOARD</p>} />
    <Route path="/login" element={<p>LOGIN</p>} />
  </>
);
const ACCOUNT: Answer = {
  status: 200,
  body: { email: 'sender@example.com', phone: '+972501234567', balanceAgorot: 523000, transactions: [] },
};
export const CREATED = '2026-11-21T09:30:00Z';
export const DONE: Answer = {
  status: 201,
  body: { id: 't9', amountAgorot: -1050, counterpartyEmail: 'receiver@example.com', createdAt: CREATED },
};
export const fail = (status: number, code: string, extra: object = {}): Answer => ({
  status,
  body: { code, message: 'server text, never shown', ...extra },
});
export const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
export const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
export const send = (to = 'receiver@example.com', amount = '10.50') => {
  type('To (email)', to);
  type('Amount (₪)', amount);
  click('Send');
};
export type Call = { init: RequestInit };
export const key = (c?: Call) => new Headers(c?.init.headers).get('Idempotency-Key');
export const body = (c?: Call) => JSON.parse(String(c?.init.body));
export const OOPS = 'Something went wrong on our side.';

export async function open(answers: Answer[]) {
  const calls = fakeFetch([ACCOUNT, ...answers]); // the guard asks first
  renderAt('/transfer', routes);
  await screen.findByLabelText('To (email)');
  return calls;
}
