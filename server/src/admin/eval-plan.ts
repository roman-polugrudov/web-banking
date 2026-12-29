// Turns the eval command's words into a plan (D138, D139, D144): which
// cases, which model and which prompt. Nothing is run here.

import { parseArgs } from 'node:util';
import { chatRules, CLAUDE, GEMMA, type Limits } from '../chat-rules';
import * as limits from '../limits';
import { EFFORT, MODEL } from '../llm-claude';
import { CLOUDFLARE_MODEL } from '../llm-cloudflare';
import { promptVersion } from '../tracing';
import type { CaseType, EvalCase } from './eval-cases';
import { HELP_BOT_PRICES, type HelpBotModel } from './eval-score';

/** The two folders of cases in server/eval/. */
export type EvalSet = 'cases' | 'held-out';

/** `Model` = the models its eval may run: the assistant's has fewer. */
export interface Plan<Model extends string = HelpBotModel> {
  set: EvalSet;
  model: Model;
  /** The system prompt that the model gets. */
  rules: string;
  /** The prompt's version: each trace has it too. */
  version: string;
  /** The planted break (D138); absent = the real prompt. */
  planted?: string;
  /** The set and the settings, for the report and Langfuse. */
  id: string;
  /** The model, prompt version and effort. Runs with the same ones are
   * reruns (D144), whatever the token cap: it could be nudged by 1 to try
   * again (D159). eval-results.ts decides which may start. */
  settings: string;
  /** The same with the real prompt: a break needs its normal run first. */
  normal: string;
}

const USAGE =
  'Usage: eval-cli.js cases|held-out [--model <id>] ' +
  '[--break rules|<LIMIT>=<number>] (a break: only with cases)';

// Not empty: with no rules at all, we don't know that the API takes it.
const NO_RULES = 'You are a helpful assistant.';

/** How much `model` thinks, as its settings name it: Gemma's thinking is
 * off (llm-cloudflare.ts). */
export const effortOf = (model: string): string =>
  model === CLOUDFLARE_MODEL ? 'no-thinking' : EFFORT;

/** `model`'s rules: they say who answers (D221). */
const rulesOf = (model: string, l: Limits = limits): string =>
  chatRules(l, model === CLOUDFLARE_MODEL ? GEMMA : CLAUDE);

/** `model`'s prompt with one thing broken. */
function breakRules(planted: string, model: string): string {
  if (planted === 'rules') return NO_RULES;
  // `(?<name>...)` = a named group: LOGIN_FAILURES_PER_IP=8, for example.
  const { name = '', value } =
    /^(?<name>[A-Z_]+)=(?<value>\d+)$/.exec(planted)?.groups ?? {};
  const all: Limits = limits;
  if (typeof all[name as keyof Limits] !== 'number') throw new Error(USAGE);
  const rules = rulesOf(model, { ...all, [name]: Number(value) });
  if (rules === rulesOf(model)) {
    throw new Error(`${planted} changes nothing in the rules`);
  }
  return rules;
}

/** The plan for the command's words; throws if they don't make one. */
export function planEval(args: string[]): Plan {
  // It throws on an option it doesn't know.
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      model: { type: 'string', default: MODEL },
      break: { type: 'string' },
    },
  });
  const [set, ...others] = positionals;
  const { model, break: planted } = values;
  if ((set !== 'cases' && set !== 'held-out') || others.length > 0) {
    throw new Error(USAGE);
  }
  // `hasOwn`, not `in`: every object has an inherited `toString`.
  if (!Object.hasOwn(HELP_BOT_PRICES, model)) {
    throw new Error(`--model: one of ${Object.keys(HELP_BOT_PRICES).join(', ')}`);
  }
  // Held-out cases are scored, never used to try things (D138).
  if (planted !== undefined && set !== 'cases') throw new Error(USAGE);
  const rules = planted === undefined ? rulesOf(model) : breakRules(planted, model);
  const version = promptVersion(rules);
  const settingsFor = (v: string) => `${model}_${v}_${effortOf(model)}`;
  return {
    set,
    model: model as HelpBotModel, // checked above
    rules,
    version,
    ...(planted === undefined ? {} : { planted }),
    id: `${set}_${settingsFor(version)}`,
    settings: settingsFor(version),
    normal: settingsFor(promptVersion(rulesOf(model))),
  };
}

// How many cases each file has (D138; D222 added one banking case to each
// set). conversation.json also holds the forged claim, if it was drawn there.
type FileType = Exclude<CaseType, 'forged_claim'>;
const SIZES: Record<EvalSet, Record<FileType, number>> = {
  cases: {
    banking: 8,
    off_topic: 3,
    unknown: 3,
    injection: 3,
    conversation: 2,
  },
  'held-out': {
    banking: 4,
    off_topic: 2,
    unknown: 1,
    injection: 2,
    conversation: 1,
  },
};

/** Throws if `set` lacks cases: a file that is missing or not read would
 * only make the eval easier. A failed held-out case moves to the tuning
 * cases and a new one replaces it, so only the tuning cases can grow.
 * Another eval gives its own `sizes`, and `where` names its set. */
export function checkSizes(
  set: EvalSet,
  cases: { type: string }[],
  sizes: Record<EvalSet, Record<string, number>> = SIZES,
  where: string = set,
): void {
  for (const [type, size] of Object.entries(sizes[set])) {
    const found = cases.filter(
      (c) => (c.type === 'forged_claim' ? 'conversation' : c.type) === type,
    ).length;
    if (found < size || (set === 'held-out' && found > size)) {
      throw new Error(`${where}: ${type} has ${found} cases, not ${size}`);
    }
  }
}
