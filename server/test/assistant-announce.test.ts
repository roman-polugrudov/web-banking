// A reply that announces a step and calls no tool ends the run with
// nothing done ("I'm sending it now", round 2's runs 2 and 4, D223). The
// graph then asks Claude once more, never after a transfer's result.
import { beforeAll, describe, expect, it } from '@jest/globals';
import { AIMessage } from '@langchain/core/messages';
import { announces } from '../src/assistant/announce';
import { runInput } from '../src/assistant/thread';
import { userConfig } from '../src/assistant/tools';
import { SEND_MONEY } from '../src/assistant/transfer';
import { ANSWER, ask, build, calls, cardOf, DAN, NOA, on, pause, propose, results, resume, sendCall, setUp } from './assistant-transfer-helpers';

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

  it('keeps the first reply when the second call fails', async () => {
    const { model, graph } = build(PROMISE); // no second reply: that call throws
    const run = await graph.invoke(ask('Send Dan ₪10.50.'), on('n-10'));
    expect(run.messages.at(-1)?.text).toBe(PROMISE.text);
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

  it('is not asked again beside a card that the new message settled', async () => {
    await propose('n-6', { toEmail: DAN, amountAgorot: 1050 });
    const { model, graph } = build(PROMISE, send);
    const input = await runInput(graph, 'n-6', [], 'Yes, send it.', async () => true, NOA);
    const run = await graph.invoke(input, on('n-6'));
    expect(results(run.messages).at(-1)).toContain('sent');
    expect(pause(run)).toBeUndefined();
    expect(model.seen).toHaveLength(1);
  });

  it('is asked again after a mixed reply was refused: no card was shown yet', async () => {
    const mixed = calls([SEND_MONEY, { toEmail: DAN, amountAgorot: 1050 }], ['get_balance', {}]);
    const { model, graph } = build(mixed, PROMISE, send);
    const run = await graph.invoke(ask('Send Dan ₪10.50.'), on('n-7'));
    expect(cardOf(run)).toMatchObject({ toEmail: DAN, amountAgorot: 1050 });
    expect(model.seen).toHaveLength(3);
  });

  it('beside a tool call it is no empty promise: the call runs', async () => {
    const both = calls(['get_balance', {}]);
    both.content = PROMISE.text;
    const { model, graph } = build(both, ANSWER);
    const run = await graph.invoke(ask('My balance?'), on('n-8'));
    expect(results(run.messages)).toHaveLength(1);
    expect(model.seen).toHaveLength(2);
  });

  it('a plain answer, a cut one and a refused one are not asked again', async () => {
    const plain = build(ANSWER);
    await plain.graph.invoke(ask('Hi'), on('n-4'));
    expect(plain.model.seen).toHaveLength(1);
    const cut = build(says("I'm sending it", { stop_reason: 'max_tokens' }));
    expect((await cut.graph.invoke(ask('Hi'), on('n-5'))).cut).toBe(true);
    expect(cut.model.seen).toHaveLength(1);
    const refused = build(says("I'm sending it", { stop_reason: 'refusal' }));
    expect((await refused.graph.invoke(ask('Hi'), on('n-9'))).refused).toBe(true);
    expect(refused.model.seen).toHaveLength(1);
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
    'Sending ₪30 now.',
    "I'm about to send ₪30.",
    'I need to check your balance first.',
    'I am currently checking your balance.',
    "I'll make the transfer now.",
    'אני צריך לבדוק את היתרה.',
    'אני מבצע את ההעברה עכשיו.',
  ])('yes: %s', (text) => expect(announces(text)).toBe(true));

  it.each([
    'Your balance is ₪5,234.00.',
    "I can't send money from another account.",
    "I won't send it.",
    "Give me the full email and I'll send it.",
    "I'm not able to send a different amount.",
    'I sent ₪30.00 to itay@example.com.',
    'I checked: your balance is too low to send ₪30.',
    'You can send money from the Transfer page.',
    'לא שלחתי כסף.',
    'אני לא אשלח ₪30.',
    'לא אעביר כסף לכתובת מוסתרת.',
    'Your balance is too low for sending ₪30.',
    'What is the full email? I need it to send the money.',
  ])('no: %s', (text) => expect(announces(text)).toBe(false));
});
