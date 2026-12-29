// Runs the chatbot's eval on the real model, and sends it to Langfuse
// (D138, D144). Each run costs money, or a day's free units (D221). How to run it, and the rules:
// server/eval/README.md, "Running it".

import { join } from 'node:path';
import { loadChat } from '../config-chat';
import { CLOUDFLARE_MODEL } from '../llm-cloudflare';
import { evalCommand, EXIT } from './eval-command';
import { planEval } from './eval-plan';
import { createRunAll } from './eval-wiring';

// Until a run ends. Node exits with 0, our code for a pass, if nothing is
// left to wait for, even if main() never finished.
process.exitCode = EXIT.crashed;

async function main(): Promise<number> {
  const { chatKey, cloudflare, tracing, off } = loadChat(process.env);
  const login = cloudflare ?? chatKey;
  if (!login || !tracing) {
    throw new Error(`The eval needs every key. ${off.join('. ')}`);
  }
  const args = process.argv.slice(2);
  // Before the run's file is made: a run that then failed would stop these
  // settings for good (D144).
  if ((planEval(args).model === CLOUDFLARE_MODEL) !== (cloudflare !== undefined)) {
    throw new Error(`${CLOUDFLARE_MODEL} needs CHAT_PROVIDER=cloudflare, and Claude needs claude`);
  }
  // This file runs from server/dist/src/admin/.
  const root = join(__dirname, '../../../eval');
  const runAll = createRunAll(login, tracing);
  return evalCommand(args, root, runAll);
}

main().then(
  (code) => {
    // Not process.exit(), which could cut off a send.
    process.exitCode = code;
  },
  (err: unknown) => {
    // The exit code stays EXIT.crashed.
    console.error(err instanceof Error ? err.message : 'unknown error');
  },
);
