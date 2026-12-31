// Two sign-ups for one email while a passcode is checked (D61): the code
// verifies only the sign-up it was mailed for, never one that replaced it,
// even when the new one drew the same six digits. The route's own answers
// are in verify.test.ts.
import { afterEach, expect, it, jest } from '@jest/globals';
import { newVersion } from '../src/store/store';
import { expectError, postVerify, setCookieLines, signedUpApp, validBody, verifyBody } from './helpers';

afterEach(() => {
  jest.restoreAllMocks();
});

it('a repeat sign-up lands while the code is checked: 401, and nothing is verified', async () => {
  const { app, code, store } = await signedUpApp();
  // Right after this request's try is counted, another sign-up for the
  // email is saved: the same code by chance, another password.
  const swap = store.swapAccount.bind(store);
  jest.spyOn(store, 'swapAccount').mockImplementationOnce(async (email, from, tried) => {
    const counted = await swap(email, from, tried);
    const pending = { ...tried!.pending!, passwordHash: 'the-other-sign-up' };
    await swap(email, tried, { ...tried!, pending, version: newVersion() });
    return counted;
  });
  const res = await postVerify(app, verifyBody(code));
  expectError(res, 401, 'INVALID_PASSCODE');
  expect(setCookieLines(res)).toEqual([]);
  // Verified here would mean: with a password that is no longer the latest.
  const now = await store.getAccount(validBody.email);
  expect(now).toMatchObject({ verified: false, pending: { passwordHash: 'the-other-sign-up' } });
});
