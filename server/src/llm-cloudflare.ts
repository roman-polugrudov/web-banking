// Gemma on Cloudflare's Workers AI behind the `llm` port (D221): the free
// help bot. It has no tools, so it never runs the assistant. Their API
// copies OpenAI's chat/completions; one plain `fetch` needs no package.

import { z } from 'zod';
import {
  LlmBadReplyError,
  LlmCutOffError,
  LlmTimeoutError,
  LlmUnavailableError,
  REPLY_KINDS,
  type Llm,
  type LlmReply,
} from './llm';
import { MAX_TOKENS, Reply, TOTAL_MS, TRY_MS } from './llm-claude';

/** The model's id in our traces and eval files; Cloudflare's own has a
 * path before it (below). */
export const CLOUDFLARE_MODEL = 'gemma-4-26b-a4b-it';
const PATH = '@cf/google/';

/** Workers AI's login. `token` is a secret. */
export interface CloudflareLogin {
  accountId: string;
  token: string;
}

export interface CloudflareOptions {
  fetch?: typeof fetch;
  tryMs?: number;
  totalMs?: number;
}

// The JSON we ask for. Reply.parse checks the answer again: Cloudflare
// doesn't promise that every reply fits.
const SHAPE = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'answer'],
  properties: {
    kind: { type: 'string', enum: [...REPLY_KINDS] },
    answer: { type: 'string' },
  },
};

// The fields we read. Without them Cloudflare's response is broken, which
// says nothing about the model's reply.
const Completion = z.object({
  choices: z.tuple(
    [
      z.object({
        finish_reason: z.string(),
        message: z.object({ content: z.string().nullish() }),
      }),
    ],
    z.unknown(), // any more choices are not read
  ),
  usage: z.object({
    prompt_tokens: z.number().int(),
    completion_tokens: z.number().int(),
  }),
});

// Cloudflare's own number for an error's cause.
const Failure = z.object({ errors: z.tuple([z.object({ code: z.number() })], z.unknown()) });
/** "You have used up your daily free allocation" (their error table). */
const ALLOWANCE_USED_UP = 3036;

/** Turns the model's reply into ours, or throws. */
function read(body: unknown): LlmReply {
  const parsed = Completion.safeParse(body);
  if (!parsed.success) {
    throw new LlmUnavailableError('Cloudflare: broken response');
  }
  const { choices, usage } = parsed.data;
  const { finish_reason, message } = choices[0];
  // First: a cut-off text can still be valid JSON.
  if (finish_reason === 'length') {
    throw new LlmCutOffError('Cloudflare: cut off at max_tokens');
  }
  if (finish_reason !== 'stop') {
    throw new LlmBadReplyError('Cloudflare: an unexpected end');
  }
  try {
    return {
      ...Reply.parse(JSON.parse(message.content ?? '')),
      usage: {
        inputTokens: usage.prompt_tokens,
        outputTokens: usage.completion_tokens,
      },
    };
  } catch (err) {
    // Bad JSON is a SyntaxError and a wrong shape a ZodError. The name
    // only: the message can hold chat text.
    const name = err instanceof Error ? err.name : 'unknown error';
    throw new LlmBadReplyError(`Cloudflare: ${name}`);
  }
}

/** The Cloudflare adapter. The caller has checked `login` (config-chat.ts). */
export function createCloudflareLlm(
  login: CloudflareLogin,
  options: CloudflareOptions = {},
): Llm {
  const url =
    'https://api.cloudflare.com/client/v4/accounts/' +
    `${login.accountId}/ai/v1/chat/completions`;
  const send = options.fetch ?? fetch;
  return {
    async answer({ system, turns }) {
      const body = JSON.stringify({
        model: PATH + CLOUDFLARE_MODEL,
        max_tokens: MAX_TOKENS,
        // The trial's settings (2026-12-28), which the eval scores again.
        temperature: 0.2,
        chat_template_kwargs: { enable_thinking: false },
        messages: [{ role: 'system', content: system }, ...turns],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'reply', strict: true, schema: SHAPE },
        },
      });
      // One time budget over both tries, as the Claude adapter has.
      const total = AbortSignal.timeout(options.totalMs ?? TOTAL_MS);
      /** One try; `retry` = another one could work. */
      const attempt = async (): Promise<{ json: unknown } | { retry: boolean; error: LlmUnavailableError }> => {
        const one = AbortSignal.timeout(options.tryMs ?? TRY_MS);
        try {
          const res = await send(url, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${login.token}`,
              'Content-Type': 'application/json',
            },
            body,
            signal: AbortSignal.any([one, total]),
          });
          if (res.ok) return { json: await res.json() };
          // The two numbers only: their text can repeat what we sent.
          const { status } = res;
          const cause = Failure.safeParse(await res.json().catch(() => undefined));
          const code = cause.success ? cause.data.errors[0].code : undefined;
          const error = new LlmUnavailableError(`Cloudflare: HTTP ${status}, code ${code ?? 'unknown'}`);
          // 408 is their timeout. 429 is "busy, try again", or the day's
          // free allowance, which another try can't bring back.
          const busy = status === 408 || (status === 429 && code !== ALLOWANCE_USED_UP);
          return { retry: busy || status >= 500, error };
        } catch (err) {
          if (one.aborted || total.aborted) {
            const error = new LlmTimeoutError('Cloudflare: time budget used up');
            return { retry: !total.aborted, error };
          }
          const name = err instanceof Error ? err.name : 'unknown error';
          return { retry: true, error: new LlmUnavailableError(`Cloudflare: ${name}`) };
        }
      };
      let result = await attempt();
      // About 1 call in 18 hung in the trial, and worked when sent again.
      if ('retry' in result && result.retry) result = await attempt();
      if ('error' in result) throw result.error;
      return read(result.json);
    },
  };
}
