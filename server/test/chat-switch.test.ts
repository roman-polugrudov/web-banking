// The help bot never sends turns the assistant saved (D135, D221): they are
// in the same chat, and can hold a balance or a transfer.
import { expect, it } from '@jest/globals';
import { chatApp, demoLogin, FakeLlm, postChat } from './chat-helpers';

it('after a switch, the bot gets its own turns only, and all are shown', async () => {
  const llm = new FakeLlm([{ answer: 'A1' }, { answer: 'A2' }, {}]);
  const { app, store, clock } = await chatApp(llm);
  const { email, cookie } = await demoLogin(app);
  await postChat(app, cookie, 'Q1');
  // As the assistant saves its answers (assistant/save.ts).
  const { expiresAt } = (await store.getChat(`account:${email}`, clock.now()))!;
  const own = { question: 'What is my balance?', answer: 'It is ₪4,210.', kind: 'answered' as const };
  await store.addToChat(`account:${email}`, own, clock.now(), expiresAt);
  await postChat(app, cookie, 'Q2');
  await postChat(app, cookie, 'Q3');
  const sent = llm.requests.map((r) => r.turns.map((t) => t.content));
  expect(sent).toEqual([['Q1'], ['Q1', 'A1', 'Q2'], ['Q1', 'A1', 'Q2', 'A2', 'Q3']]);
  const chat = await store.getChat(`account:${email}`, clock.now());
  expect(chat!.turns.map((t) => t.content)).toContain('It is ₪4,210.');
});
