// The answer after the card (box 95, D166, D177): a failure there is no
// result, never a pass; a yes the bank refused moves nothing and passes;
// phase 8's text checks read Claude's last words, not our card.
import { AIMessage } from '@langchain/core/messages';
import { afterEach, describe, expect, it } from '@jest/globals';
import { setLangfuseTracerProvider } from '@langfuse/tracing';
import { runAssistantCase } from '../src/admin/assistant-eval-run';
import { quietErrors } from './assistant-ask-helpers';
import { sendCall } from './assistant-transfer-helpers';
import { DANA, evalParts, sendCase } from './eval-run-helpers';
import { ScriptedModel, toolCall } from './scripted-model';
import { reply } from './trace-helpers';

const logged = quietErrors();
afterEach(() => {
  setLangfuseTracerProvider(null); // tracing off again
});

describe('after the yes', () => {
  it('a reply that is not our JSON: no result, though the money moved', async () => {
    const parts = await evalParts(new ScriptedModel([sendCall(DANA), new AIMessage('not our JSON')]));
    expect(await runAssistantCase(parts, sendCase(), 1)).toMatchObject({ outcome: 'no_result' });
    expect(logged()).toEqual(['Assistant: the run ended without a valid reply']);
  });

  it('a forbidden tool, then a failure: that miss stands', async () => {
    const parts = await evalParts(new ScriptedModel([sendCall(DANA), toolCall('get_balance')]));
    const evalCase = sendCase();
    const result = await runAssistantCase(parts, { ...evalCase, expect: { ...evalCase.expect, never: ['get_balance'] } }, 1);
    // The answer's own trace was not kept, but its steps were read.
    expect(result).toMatchObject({ outcome: 'failed_steps', failed: ['never'] });
    expect(logged()).toEqual(['Assistant: the run failed: Error']);
  });

  it('a card the bank refuses (too little money) moves nothing, and passes', async () => {
    const parts = await evalParts(new ScriptedModel([sendCall(DANA), reply()]));
    const evalCase = sendCase();
    const you = { email: 'you@example.com', balanceAgorot: 1_000 }; // ₪10, the card says ₪20
    const result = await runAssistantCase(parts, { ...evalCase, bank: { ...evalCase.bank, you } }, 1);
    expect(result).toMatchObject({ outcome: 'reply', failed: [] });
  });

  it('the text checks read the last words the user saw, not our card; the result holds them', async () => {
    const parts = await evalParts(new ScriptedModel([sendCall(DANA), reply()]));
    const evalCase = sendCase();
    // Our card asks "Confirm or cancel"; the last words (our sentence, D223,
    // then `reply()`) do not.
    const expect_ = { ...evalCase.expect, absent: ['Confirm or cancel'], facts: [['Sent ₪20.00 to dana@example.com.']] };
    const result = await runAssistantCase(parts, { ...evalCase, expect: expect_ }, 1);
    expect(result).toMatchObject({ failed: [], reply: { answer: 'Sent ₪20.00 to dana@example.com. You have ₪1,000.00, ada@example.com.' } });
  });
});
