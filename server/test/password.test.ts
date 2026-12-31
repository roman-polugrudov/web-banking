// The same password typed on two keyboards must match (D97). A letter with
// an accent can arrive as one character or as a letter plus a mark, and
// some keyboards send full-width letters: NFKC turns each into one form.
import { describe, expect, it } from '@jest/globals';
import { hashPassword, verifyPassword } from '../src/services/password';

// A light Argon2 cost, as in helpers.ts (WB-46).
const COST = { memoryCost: 1024, timeCost: 1 };

// `\u00e9` = é as one character; `e\u0301` = e, then an accent mark;
// `\uff43` = a full-width c.
const ONE = 'caf\u00e9 battery staple';
const TWO = 'cafe\u0301 battery staple';
const WIDE = '\uff43af\u00e9 battery staple';

describe('passwords are compared in one Unicode form (D97)', () => {
  it.each([
    ['one character at sign-up, two at log-in', ONE, TWO],
    ['two at sign-up, one at log-in', TWO, ONE],
    ['a full-width letter at log-in', ONE, WIDE],
  ])('%s: it matches', async (_name, signedUp, typed) => {
    expect(signedUp).not.toBe(typed); // different text
    expect(await verifyPassword(await hashPassword(signedUp, COST), typed)).toBe(true);
  });

  it('another letter still fails: e is not é', async () => {
    const hash = await hashPassword(ONE, COST);
    expect(await verifyPassword(hash, 'cafe battery staple')).toBe(false);
  });
});
