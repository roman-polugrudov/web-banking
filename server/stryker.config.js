// The mutation run (D216): StrykerJS breaks one line of the code at a
// time and reruns the tests; a break that no test notices "survived".
// By hand only, one source file per run: each break reruns Jest with its
// in-memory MongoDB, so the whole server would take hours.
//
//   MUTATE=chat-caps npm run mutate -w server
//
// Each run names the tests that own its file's rules, so a break must be
// caught there, not by a far test that happens to pass through.
const RUNS = {
  'transfer': ['src/services/transfer.ts', ['transfers', 'demo-transfers', 'admin-receiver', 'notices']],
  'mongo-transfer': ['src/store/mongo/transfer.ts', ['mongo-transfer*', 'mongo-idempotency', 'transfers', 'demo-transfers']],
  'assistant-transfer': ['src/assistant/transfer.ts', ['assistant-transfer*', 'assistant-confirm*', 'assistant-repair*']],
  'confirm': ['src/assistant/confirm.ts', ['assistant-confirm*', 'assistant-repair*', 'assistant-traces']],
  'bank': ['src/assistant/bank.ts', ['assistant-transfer*', 'assistant-confirm*', 'assistant-repair*']],
  'chat-caps': ['src/services/chat-caps.ts', ['chat', 'chat-count', 'chat-visitor', 'assistant-ask*', 'assistant-confirm']],
  'limiter': ['src/services/limiter.ts', ['limiter', 'login', 'chat-count', 'call-caps', 'calls-mails', 'demo']],
  'call-caps': ['src/services/call-caps.ts', ['call-caps', 'calls-*']],
  'mask': ['src/mask.ts', ['mask*']],
  'llm-claude': ['src/llm-claude.ts', ['llm-*', 'chat-model']],
};

const name = process.env.MUTATE ?? '';
const run = RUNS[name];
if (!run) throw new Error(`MUTATE=<one of ${Object.keys(RUNS).join(', ')}>, not '${name}'`);
const [file, tests] = run;

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
module.exports = {
  mutate: [file],
  testRunner: 'jest',
  // The test list goes to Jest itself. Stryker's own `testFiles` and its
  // related-tests search reach the first run only (10.2.0): a break then
  // ran no test and "survived", or ran the whole suite and timed out.
  jest: {
    enableFindRelatedTests: false,
    config: { testMatch: tests.map((test) => `<rootDir>/test/${test}.test.ts`) },
  },
  // Skips the tests a break cannot reach.
  coverageAnalysis: 'perTest',
  // One at a time: two Jest processes pass heavy.sh's memory cap.
  concurrency: 1,
  // Room for a slow start of the in-memory MongoDB: a timeout counts as a
  // caught break, so a slow machine must not cause one.
  timeoutMS: 30_000,
  // Types are checked by `npm run typecheck`; ts-jest only transpiles.
  reporters: ['clear-text'],
  clearTextReporter: { allowColor: false, logTests: false, reportTests: false, reportScoreTable: true },
};
