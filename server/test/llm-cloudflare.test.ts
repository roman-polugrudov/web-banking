// The Cloudflare adapter behind the `llm` port (D221): which request it
// sends, and how each way it can fail comes back. Only `fetch` is fake.
import { describe, expect, it } from '@jest/globals';
import { LlmBadReplyError, LlmCutOffError, LlmTimeoutError, LlmUnavailableError } from '../src/llm';
import { createCloudflareLlm } from '../src/llm-cloudflare';
import { fakeClaude } from './claude-helpers';

const login = { accountId: '0123456789abcdef'.repeat(2), token: 'test-only-token' };
const request = {
  system: 'Rules: banking help only.',
  turns: [{ role: 'user' as const, content: 'Can I send ₪5?' }],
};
const good = { kind: 'answered', answer: 'Yes, you can.' };

/** A chat/completions answer, as Workers AI sends it. */
const answer = (content: string | null, finish_reason = 'stop') => ({
  status: 200,
  body: {
    choices: [{ message: { role: 'assistant', content }, finish_reason }],
    usage: { prompt_tokens: 2100, completion_tokens: 30 },
  },
});
/** Cloudflare's error; `code` = its own number for the cause. */
const failure = (status: number, code = 1) => ({
  status,
  body: { errors: [{ code, message: 'a message that must not be repeated' }] },
});

/** Asks an adapter whose fetch plays `script` back. */
function ask(script: Parameters<typeof fakeClaude>, times = {}) {
  const fake = fakeClaude(...script);
  const llm = createCloudflareLlm(login, { ...times, fetch: fake.fetch });
  return { calls: fake.calls, reply: llm.answer(request) };
}

describe('a request to Cloudflare', () => {
  it('sends the rules, the turns and the shape; returns the usage', async () => {
    const { calls, reply } = ask([answer(JSON.stringify(good))]);
    expect(await reply).toEqual({
      ...good,
      usage: { inputTokens: 2100, outputTokens: 30 },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${login.accountId}/ai/v1/chat/completions`,
    );
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${login.token}`);
    expect(calls[0]!.body).toMatchObject({
      model: '@cf/google/gemma-4-26b-a4b-it',
      messages: [{ role: 'system', content: request.system }, ...request.turns],
      response_format: { type: 'json_schema' },
      // As it was tested: with thinking on, the trial's answers were slow.
      chat_template_kwargs: { enable_thinking: false },
    });
  });
});

describe('an answer that is not an answer', () => {
  it('cut off at the token cap: LlmCutOffError', async () => {
    const { reply } = ask([answer(JSON.stringify(good), 'length')]);
    await expect(reply).rejects.toBeInstanceOf(LlmCutOffError);
  });

  it('any end but `stop`: LlmBadReplyError', async () => {
    const { reply } = ask([answer(JSON.stringify(good), 'content_filter')]);
    await expect(reply).rejects.toBeInstanceOf(LlmBadReplyError);
  });

  it.each([
    ['bad JSON', '{"kind":'],
    ['no text', null],
    ['a wrong kind', '{"kind":"confirm","answer":"x"}'],
    ['a blank answer', '{"kind":"answered","answer":" "}'],
  ])('%s: LlmBadReplyError, not retried', async (_name, text) => {
    const { calls, reply } = ask([answer(text)]);
    await expect(reply).rejects.toBeInstanceOf(LlmBadReplyError);
    expect(calls).toHaveLength(1);
  });

  it('a broken response is not the model’s bad reply', async () => {
    for (const body of [{}, { choices: [] }, { ...answer('{}').body, usage: undefined }]) {
      const err: unknown = await ask([{ status: 200, body }]).reply.catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LlmUnavailableError);
      expect(err).not.toBeInstanceOf(LlmBadReplyError);
    }
  });
});

describe('a call that fails', () => {
  it.each([
    // The day's free allowance is used up: a second try can't help.
    ['the allowance is used up', failure(429, 3036), 1],
    // The same status, another cause: "try again" (their error table).
    ['out of capacity, twice', failure(429, 3040), 2],
    ['their own timeout, twice', failure(408, 3007), 2],
    ['a bad token', failure(401), 1],
    ['a server error, twice', failure(500), 2],
    ['no connection, twice', 'down' as const, 2],
  ])('%s: LlmUnavailableError', async (_name, step, tries) => {
    const { calls, reply } = ask([step]);
    const err: unknown = await reply.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmUnavailableError);
    // The log may print this message: no API text, token or account in it.
    expect(String(err)).not.toMatch(/must not be repeated|test-only|0123456789/);
    expect(calls).toHaveLength(tries);
  });

  it('a hung try is cut off and retried once', async () => {
    const { calls, reply } = ask(['hang', answer(JSON.stringify(good))], { tryMs: 50 });
    expect((await reply).kind).toBe('answered');
    expect(calls).toHaveLength(2);
  });

  it('two hung tries, or one time budget for all: LlmTimeoutError', async () => {
    const twice = ask(['hang'], { tryMs: 30 });
    await expect(twice.reply).rejects.toBeInstanceOf(LlmTimeoutError);
    expect(twice.calls).toHaveLength(2);
    // One try alone could take 5 s; the budget ends it at 0.1 s.
    const started = Date.now();
    const { calls, reply } = ask(['hang'], { tryMs: 5_000, totalMs: 100 });
    await expect(reply).rejects.toBeInstanceOf(LlmTimeoutError);
    expect(calls).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(3_000);
  });
});
