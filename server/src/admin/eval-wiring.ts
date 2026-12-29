// Connects the eval command to the model and Langfuse. It isn't in
// eval-cli.ts, because a test can't import that without starting it.

import { LangfuseClient } from '@langfuse/client';
import type { SpanExporter } from '@opentelemetry/sdk-trace-base';
import { createChatModel } from '../chat-model';
import type { TracingSettings } from '../config-chat';
import { CLOUDFLARE_MODEL, type CloudflareLogin } from '../llm-cloudflare';
import { startTracing } from '../tracing';
import type { RunAll } from './eval-command';
import { countTraces, runExperiment } from './eval-langfuse';

/** The login for `model`, or throws: a run on the other AI would be saved
 * under this one's name. */
export function loginFor(
  model: string,
  { chatKey, cloudflare }: { chatKey?: string; cloudflare?: CloudflareLogin },
): string | CloudflareLogin {
  const login = model === CLOUDFLARE_MODEL ? cloudflare : chatKey;
  if (!login) {
    throw new Error(`${CLOUDFLARE_MODEL} needs CHAT_PROVIDER=cloudflare, and Claude needs claude`);
  }
  return login;
}

/** The real run. `login` = Claude's key, or Cloudflare's login for Gemma
 * (eval-cli.ts checks that it fits the plan's model). `fakes` = for the tests, in place of the network. */
export function createRunAll(
  login: string | CloudflareLogin,
  tracing: TracingSettings,
  fakes: { fetch?: typeof fetch; exporter?: SpanExporter } = {},
): RunAll {
  return async (plan, cases) => {
    // Never `production`, whatever the shell says (D153).
    const environment = 'sdk-experiment';
    const processor = startTracing({ ...tracing, environment }, fakes.exporter);
    const { model, rules, version: promptVersion, set, planted } = plan;
    const chat = createChatModel(login, { model, fetch: fakes.fetch });
    if (!chat) throw new Error('There is no login for the model');
    const client = new LangfuseClient(tracing);
    // With the time, so that the traces of an older run never count.
    const runName = `${plan.id}_${new Date().toISOString()}`;
    const { results, linked } = await runExperiment(
      client,
      cases,
      // The plan's rules, not chat.rules: a break is only in the plan.
      { llm: chat.llm, rules },
      {
        runName,
        // Langfuse doesn't mask these: no case text here.
        metadata: { set, model, promptVersion, ...(planted && { planted }) },
      },
    );
    return {
      results,
      linked,
      // Called once the score is saved. forceFlush waits for the traces
      // being sent, and rejects if one failed: the count shows that.
      countTraces: async () => {
        await processor.forceFlush().catch(() => undefined);
        return countTraces(client, runName, results.length);
      },
    };
  };
}
