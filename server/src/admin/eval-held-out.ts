// When the held-out cases may be scored (D138): once, and once more only
// if the first score failed and its failed cases were moved and replaced.
// Round 2 (D222): when both are used, one score more, of a new prompt on
// new cases, since the bots' rules gained new content.
// eval-results.ts has checked the rest: these settings (D159) never failed,
// so a second score has a new prompt, model or effort.

import { caseHash, questionHash, type Result } from './eval-files';
import type { SuiteCase } from './eval-suite';

// Fixed names, so two runs at once can't both be the second score, or
// round 2's.
const [FIRST, SECOND] = ['held-out-1.json', 'held-out-2.json'];
const ROUND_2 = 'held-out-round-2.json';

/** Throws unless each failed case of `last` is in cases/, unchanged. */
function checkInTuning(last: Result, tuning: SuiteCase[]): void {
  const now = new Set(tuning.map(caseHash));
  if (!(last.failedHashes ?? []).every((h) => now.has(h))) {
    throw new Error('First move each failed held-out case to cases/');
  }
}

/** Throws unless a second score may follow `first`, as far as that can be
 * checked without reading the held-out cases. */
function checkMoved(first: Result, tuning: SuiteCase[]): void {
  // A pass needs no second score. A first one that crashed may have been
  // about to fail, so the developer decides about its file.
  if (first.failed !== true) {
    throw new Error("The first held-out score didn't fail: no second one");
  }
  if (!first.failedHashes?.length) {
    throw new Error('First move each failed held-out case: none is named');
  }
  checkInTuning(first, tuning);
}

/** Throws unless round 2 may follow round 1's `scores`, as far as that can
 * be checked without reading the held-out cases. The second score may have
 * passed or failed; `settings` = the run's. */
function checkRound2(scores: Result[], settings: string, tuning: SuiteCase[]): void {
  if (scores.some((score) => score.status !== 'done')) {
    throw new Error('A held-out score crashed: now the developer decides');
  }
  if (scores.some((score) => score.settings === settings)) {
    throw new Error('Round 2 scores a new prompt: round 1 scored this one');
  }
  scores.forEach((score) => checkInTuning(score, tuning));
}

/** Throws unless `cases` are those of `last`, with each failed one
 * replaced by a case of its type: its type sets its mark (D144). `more` =
 * round 2: other new cases may come too, and at least one case is new. */
function checkReplaced(
  last: Result,
  tuning: SuiteCase[],
  cases: SuiteCase[],
  more: boolean,
): void {
  const failed = new Set(last.failedHashes);
  const held = new Set(cases.map(caseHash));
  // Each of them must be in held-out, unless it failed.
  if (last.cases.some((h) => held.has(h) === failed.has(h))) {
    throw new Error(
      'Held-out: the failed cases must go, and the others must stay',
    );
  }
  const added = cases.filter((c) => !last.cases.includes(caseHash(c)));
  // Each failed case takes one new case of its type; `spare` = the rest.
  const spare = added.map((c) => c.type);
  for (const { type } of tuning.filter((c) => failed.has(caseHash(c)))) {
    const at = spare.indexOf(type);
    if (at < 0) throw new Error('Held-out: a new case needs the type of the failed one');
    spare.splice(at, 1);
  }
  if (!more && spare.length > 0) {
    throw new Error('Held-out: a new case needs the type of the failed one');
  }
  if (more && added.length === 0) {
    throw new Error('Held-out: round 2 needs a new case');
  }
}

/** Throws if a question isn't new to tuning, or is there twice. `seen` =
 * the question hashes of every saved tuning run; an undecided run isn't
 * saved. */
function checkUnseen(cases: SuiteCase[], seen: Set<string>): void {
  const questions = cases.map(questionHash);
  if (questions.some((q) => seen.has(q))) {
    throw new Error(
      'Held-out has a question that tuning has seen: replace it there, or ' +
        'ask the developer if its case must stay. Taking it out of cases/ ' +
        'is not enough',
    );
  }
  if (new Set(questions).size !== questions.length) {
    throw new Error('A question is twice in held-out');
  }
}

/** Picks this score's file and reads its cases, or throws. The normal run
 * has passed on `tuning`, with these `settings`. `read` gives a result file, if there is one;
 * `load` reads the held-out cases, so every check that doesn't need them
 * comes first. */
export function openHeldOut<C extends SuiteCase>(
  settings: string,
  tuning: SuiteCase[],
  seen: Set<string>,
  read: (name: string) => Result | undefined,
  load: () => C[],
): { name: string; cases: C[] } {
  if (read(ROUND_2)) {
    throw new Error('Round 2 was scored: now the developer decides');
  }
  const first = read(FIRST);
  const second = read(SECOND);
  if (first && second) checkRound2([first, second], settings, tuning);
  else if (first) checkMoved(first, tuning);
  else if (second) throw new Error(`${SECOND} has no ${FIRST}: the developer decides`);
  const cases = load();
  const last = second ?? first;
  if (last) checkReplaced(last, tuning, cases, second !== undefined);
  checkUnseen(cases, seen);
  return { name: second ? ROUND_2 : first ? SECOND : FIRST, cases };
}
