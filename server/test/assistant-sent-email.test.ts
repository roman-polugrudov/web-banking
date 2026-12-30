// After a payment the user always reads who was paid (D223): when
// Claude's words leave the receiver's email out ("Sent to Dov."), our own
// sentence, built from the card, goes first (round 2's runs 1 and 3).
import { beforeAll, describe, expect, it } from '@jest/globals';
import { addAccount, carded, chatOf, openAsk } from './assistant-ask-helpers';
import { AIMessage } from '@langchain/core/messages';
import { sendCall } from './assistant-transfer-helpers';

beforeAll(async () => {
  await openAsk();
  await addAccount('dov@example.com', 0);
});
const reply = (answer: string) => new AIMessage(JSON.stringify({ kind: 'answered', answer }));
const OURS = 'Sent ₪10.50 to dov@example.com.';

describe('the reply after a card', () => {
  it('sent, no email in it: our sentence first, and saved so', async () => {
    const { answer } = await carded('s1@example.com', [reply('Your money went to Dov.')]);
    const told = `${OURS} Your money went to Dov.`;
    expect(await answer(true)).toMatchObject({ kind: 'answered', answer: told, transfer: { status: 'sent' } });
    const turns = (await chatOf('s1@example.com'))?.turns;
    expect(turns?.at(-1)?.content).toMatch(/^Sent ₪10\.50 to .+ Your money went to Dov\.$/);
  });

  it("sent, with the email in any letter case: Claude's words alone", async () => {
    const { answer } = await carded('s2@example.com', [reply('I sent it to Dov@Example.com.')]);
    expect(await answer(true)).toMatchObject({ answer: 'I sent it to Dov@Example.com.' });
  });

  it.each([
    ['h', 'שלחתי ₪10.50 ל-dov@example.com.'],
    ['p', "₪10.50 is now in dov@example.com's account."],
  ])("inside other text it still counts (%s)", async (name, words) => {
    const { answer } = await carded(`in-${name}@example.com`, [reply(words)]);
    expect(await answer(true)).toMatchObject({ answer: words });
  });

  it("another address that only contains it is not the receiver's", async () => {
    const { answer } = await carded('s3@example.com', [reply('Sent to not-dov@example.com.')]);
    expect(await answer(true)).toMatchObject({ answer: `${OURS} Sent to not-dov@example.com.` });
  });

  it('cancelled: as before; paid, then a new card: both are told', async () => {
    const no = await carded('s4@example.com', [reply('Cancelled.')]);
    expect(await no.answer(false)).toMatchObject({ answer: 'Cancelled.', transfer: { status: 'cancelled' } });
    const next = await carded('s5@example.com', [sendCall({ toEmail: 'dov@example.com', amountAgorot: 200 })]);
    expect(await next.answer(true)).toMatchObject({ kind: 'confirm', answer: expect.stringMatching(/^Sent ₪10\.50 to dov@example\.com\. Send ₪2\.00 to dov@example\.com\?/) });
  });
});
