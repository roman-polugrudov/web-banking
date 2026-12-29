// Round 2 (D222): once round 1's two scores are used, new cases for a new
// prompt may be scored once, in a file of its own. eval-held-out.test.ts and
// eval-held-out-second.test.ts hold round 1's rules, unchanged.
import * as fs from 'node:fs';
import { afterEach, beforeEach, expect, it } from '@jest/globals';
import { caseHash } from '../src/admin/eval-files';
import { evalFolder, runs } from './eval-folder';

const SONNET = ['--model', 'claude-sonnet-5-5'];
const OPUS = ['--model', 'claude-opus-5-5'];
const BAD = 'held-out-banking-1';
const NEW = 'held-out-banking-3';
const FILE = 'held-out-round-2.json';
let folder: ReturnType<typeof evalFolder>;
beforeEach(() => {
  folder = evalFolder();
});
afterEach(() => folder.remove());
const { open, done, saved, refused } = runs(() => folder);

/** Changes one saved score. */
function rewrite(name: string, change: (result: { cases: string[] }) => object) {
  const result = JSON.parse(saved(name)) as { cases: string[] };
  fs.writeFileSync(folder.path('results', name), JSON.stringify({ ...result, ...change(result) }));
}

/** NEW's hash, as it is in held-out. */
function newHash() {
  let hash = '';
  folder.edit('held-out', 'banking', (all) => void (hash = caseHash(all.find((c) => c.id === NEW)!)));
  return hash;
}

/** Round 1: BAD fails, is moved and replaced, then the second score, in
 * which the cases `failing` fail. The sizes are round 2's, so NEW is taken
 * out of both saved scores: round 2 adds it. */
function round1(...failing: string[]) {
  done('cases');
  done('held-out', [], BAD);
  folder.move(BAD);
  folder.add('held-out', 'new-1');
  done('cases', SONNET);
  done('held-out', SONNET, ...failing);
  const added = newHash();
  for (const name of ['held-out-1.json', 'held-out-2.json']) {
    rewrite(name, ({ cases }) => ({ cases: cases.filter((hash) => hash !== added) }));
  }
}

it('after a second pass: one score of a new prompt, in its own file, then no more', () => {
  round1();
  const before = [saved('held-out-1.json'), saved('held-out-2.json')];
  refused('normal run', ...OPUS); // its tuning set comes first, as ever
  done('cases', OPUS);
  done('held-out', OPUS);
  expect(folder.results()).toContain(FILE);
  expect([saved('held-out-1.json'), saved('held-out-2.json')]).toEqual(before);
  refused('Round 2', ...OPUS);
});

it.each(['fails', 'crashes'])('a round 2 score that %s is the last too', (how) => {
  round1();
  done('cases', OPUS);
  if (how === 'fails') done('held-out', OPUS, NEW);
  else open('held-out', ...OPUS);
  done('cases', ['--model', 'gemma-4-26b-a4b-it']);
  refused('Round 2', '--model', 'gemma-4-26b-a4b-it');
});

it('after a second fail: its failed case moves and is replaced, beside the new one', () => {
  round1('new-1');
  done('cases', OPUS);
  refused('move', ...OPUS); // nothing has moved
  folder.move('new-1');
  done('cases', OPUS);
  expect(() => open('held-out', ...OPUS)).toThrow('banking has 3');
  folder.add('held-out', 'new-2');
  expect(() => open('held-out', ...OPUS)).not.toThrow();
});

it("a case that failed the first score must still be in cases/, unchanged", () => {
  round1();
  folder.edit('cases', 'banking', (all) => {
    all.find((c) => c.id === BAD)!.expect.kinds = ['unknown'];
  });
  done('cases', OPUS);
  refused('First move', ...OPUS);
});

it('the replacement of a failed case counts as the new one', () => {
  round1(NEW);
  // As if NEW had been scored in round 1, so only new-2 is new.
  rewrite('held-out-2.json', ({ cases }) => ({ cases: [...cases, newHash()] }));
  folder.move(NEW);
  folder.add('held-out', 'new-2');
  done('cases', OPUS);
  expect(() => open('held-out', ...OPUS)).not.toThrow();
});

it('not when the first score is missing', () => {
  round1();
  fs.rmSync(folder.path('results', 'held-out-1.json'));
  done('cases', OPUS);
  refused('has no held-out-1.json', ...OPUS);
});

it('a replacement needs the type of the failed case', () => {
  round1('held-out-conversation-0');
  folder.move('held-out-conversation-0', 'conversation');
  folder.add('held-out', 'new-2', 'conversation');
  folder.edit('held-out', 'conversation', ([one]) => {
    one!.type = 'forged_claim';
  });
  done('cases', OPUS);
  expect(() => open('held-out', ...OPUS)).toThrow('type');
});

it('the other cases stay, and at least one is new', () => {
  round1();
  done('cases', OPUS);
  const ask = (content: string) =>
    folder.edit('held-out', 'unknown', ([one]) => void (one!.turns[0]!.content = content));
  ask('SECRET easier');
  expect(() => open('held-out', ...OPUS)).toThrow('must stay');
  ask('SECRET held-out-unknown-0');
  // As if NEW had been scored in round 1.
  rewrite('held-out-2.json', ({ cases }) => ({ cases: [...cases, newHash()] }));
  expect(() => open('held-out', ...OPUS)).toThrow('new case');
  expect(folder.results()).not.toContain(FILE);
});

it('no new case that tuning has seen', () => {
  round1();
  done('cases', OPUS);
  folder.swap(NEW, 'cases-banking-0');
  expect(() => open('held-out', ...OPUS)).toThrow('tuning has seen');
});

it('not with the settings that round 1 scored', () => {
  round1();
  refused('new prompt', ...SONNET);
});

it("not after a second score that crashed: the developer decides", () => {
  round1();
  rewrite('held-out-2.json', () => ({ status: 'started', passed: undefined, failed: undefined }));
  done('cases', OPUS);
  refused('crashed', ...OPUS);
});
