// The app's chat (D143): the AI that answers, traced, with its rules. It is
// here, not in server.ts, because a test can't import server.ts without
// starting it.

import type { ChatModel } from './app';
import { chatRules, GEMMA } from './chat-rules';
import * as limits from './limits';
import { type ClaudeOptions, createClaudeLlm, MODEL } from './llm-claude';
import {
  CLOUDFLARE_MODEL,
  type CloudflareLogin,
  createCloudflareLlm,
} from './llm-cloudflare';
import { traceLlm } from './tracing';

/** The model and its rules, always together; undefined without a login, and
 * chat then answers 503. `login` = Claude's API key, or Cloudflare's login
 * (D221). Traced only if startTracing has run. */
export function createChatModel(
  login: string | CloudflareLogin | undefined,
  options: ClaudeOptions = {},
): ChatModel | undefined {
  if (typeof login === 'object') {
    const gemma = createCloudflareLlm(login, options);
    return {
      llm: traceLlm(gemma, CLOUDFLARE_MODEL),
      rules: chatRules(limits, GEMMA),
    };
  }
  const claude = createClaudeLlm(login, options);
  if (!claude) return undefined;
  // The same id that the adapter sends, so the trace's cost is right.
  const model = options.model ?? MODEL;
  return { llm: traceLlm(claude, model), rules: chatRules() };
}
