// What a yes can end in besides "sent" (D169, D173): cases that no test
// noticed when they were broken on purpose (the mutation run, D216).
import { beforeAll, describe, expect, it } from '@jest/globals';
import { bankPay, type Pay } from '../src/assistant/bank';
import { answerCard } from '../src/assistant/confirm';
import { addAccount, carded, clock, openAsk, quietErrors, setUp, store } from './assistant-ask-helpers';
import { ANSWER, sendCall } from './assistant-transfer-helpers';
import { ScriptedModel } from './scripted-model';

const DOV = 'dov@example.com';
beforeAll(async () => {
  await openAsk();
  await addAccount(DOV, 0);
});
quietErrors(); // no test here may log an error
const balanceOf = async (email: string) => (await store.getAccount(email))?.balanceAgorot;
// Built per call: `store` exists only once `openAsk` has run.
const pay = (...args: Parameters<Pay>) =>
  bankPay({ store, clock, notifier: { transferReceived: () => undefined } })(...args);

describe('a yes that does not end in "sent"', () => {
  it("the bank refuses: its code comes with the answer, and with the answer's repeat", async () => {
    const { answer } = await carded('ada@example.com');
    // The money goes elsewhere while the card waits.
    expect(await pay('ada@example.com', { toEmail: DOV, amountAgorot: 99_000 }, 'key-ada')).toEqual({ status: 'sent' });
    const refused = { transfer: { status: 'refused', code: 'INSUFFICIENT_FUNDS' } };
    expect(await answer(true)).toMatchObject(refused);
    expect(await answer(true)).toMatchObject(refused);
    expect(await balanceOf('ada@example.com')).toBe(1_000);
  });

  it('Claude proposes another transfer after it: the new card comes with the answer and waits', async () => {
    const another = sendCall({ toEmail: DOV, amountAgorot: 200 });
    const { answer } = await carded('ben@example.com', [another, ANSWER]);
    const first = await answer(true);
    expect(first).toMatchObject({ kind: 'confirm', transfer: { status: 'sent' }, confirmation: { toEmail: DOV, amountAgorot: 200 } });
    expect(await balanceOf('ben@example.com')).toBe(100_000 - 1050); // the second one waits
    const id = 'confirmation' in first ? first.confirmation?.confirmationId : undefined;
    expect(await answer(true, id)).toMatchObject({ transfer: { status: 'sent' } });
    expect(await balanceOf('ben@example.com')).toBe(100_000 - 1250);
  });

  it('no chat at all: a 404, not a 500', async () => {
    const { assistant, asker } = await setUp('cal@example.com', new ScriptedModel([]));
    const body = { confirmationId: '00000000-0000-4000-8000-000000000000', confirm: true };
    await expect(answerCard({ store }, assistant, asker, 'cal@example.com', body)).rejects.toMatchObject({ status: 404 });
  });

  it('only a 422 is told as refused: a sender with no account fails the run (D169)', async () => {
    await expect(pay('gone@example.com', { toEmail: DOV, amountAgorot: 100 }, 'key-gone')).rejects.toMatchObject({
      status: 401,
      code: 'NOT_LOGGED_IN',
    });
  });
});
