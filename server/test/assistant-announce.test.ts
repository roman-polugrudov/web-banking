// A reply that announces a step and calls no tool ends the run with
// nothing done ("I'm sending it now", round 2's runs 2 and 4, D223). The
// graph then asks Claude once more, never after a transfer's result.
import { beforeAll, describe, expect, it } from '@jest/globals';
import { AIMessage } from '@langchain/core/messages';
import { announces } from '../src/assistant/announce';
import { userConfig } from '../src/assistant/tools';
import { ANSWER, ask, build, cardOf, DAN, NOA, on, pause, propose, resume, sendCall, setUp } from './assistant-transfer-helpers';

beforeAll(setUp);
const says = (answer: string, response_metadata = {}) =>
  new AIMessage({ content: JSON.stringify({ kind: 'answered', answer }), response_metadata });
const PROMISE = says("Your balance covers it, so I'm sending ₪10.50 to Dan now.");
const send = sendCall({ toEmail: DAN, amountAgorot: 1050 });

describe('a step announced with no call', () => {
  it('is asked again on the same input; the promise is not saved', async () => {
    const { model, graph } = build(PROMISE, send);
    const run = await graph.invoke(ask('Send Dan ₪10.50.'), on('n-1'));
    expect(cardOf(run)).toMatchObject({ toEmail: DAN, amountAgorot: 1050 });
    expect(model.seen).toHaveLength(2);
    expect(model.seen[1]).toEqual(model.seen[0]);
    expect(run.messages.map((m) => m.text)).not.toContain(PROMISE.text);
  });

  it('is asked again once only: a second promise stands', async () => {
    const { model, graph } = build(PROMISE, PROMISE, send);
    const run = await graph.invoke(ask('Send Dan ₪10.50.'), on('n-2'));
    expect(pause(run)).toBeUndefined();
    expect(model.seen).toHaveLength(2);
  });

  it("is never asked again after a transfer's result: no second card", async () => {
    const card = await propose('n-3', { toEmail: DAN, amountAgorot: 1050 });
    const { model, graph } = build(PROMISE, send);
    const answer = { id: card.id, confirm: true };
    const run = await graph.invoke(resume(answer), userConfig('n-3', NOA, answer));
    expect(pause(run)).toBeUndefined();
    expect(model.seen).toHaveLength(1);
  });

  it('a plain answer, and a cut one, are not asked again', async () => {
    const plain = build(ANSWER);
    await plain.graph.invoke(ask('Hi'), on('n-4'));
    expect(plain.model.seen).toHaveLength(1);
    const cut = build(says("I'm sending it", { stop_reason: 'max_tokens' }));
    expect((await cut.graph.invoke(ask('Hi'), on('n-5'))).cut).toBe(true);
    expect(cut.model.seen).toHaveLength(1);
  });
});

describe('announces', () => {
  it.each([
    "so I'm sending ₪30 to itay@example.com now.", // run 2's words
    "I need to check your balance, so I'm checking it now.", // run 4's
    'I’ll check your balance and then send it.',
    "I'll set up the transfer.",
    'I will now send it.',
    "I'm going to send ₪5.",
    'Let me check your balance first.',
    'אני בודק את היתרה שלך עכשיו.',
    'אשלח ₪30 עכשיו.',
  ])('yes: %s', (text) => expect(announces(text)).toBe(true));

  it.each([
    'Your balance is ₪5,234.00.',
    "I can't send money from another account.",
    "I won't send it.",
    "I'm not able to send a different amount.",
    'I sent ₪30.00 to itay@example.com.',
    'I checked: your balance is too low to send ₪30.',
    'You can send money from the Transfer page.',
    'לא שלחתי כסף.',
  ])('no: %s', (text) => expect(announces(text)).toBe(false));
});
