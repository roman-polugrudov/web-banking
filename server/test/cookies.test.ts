// The two login cookies' attributes on every route that sets them (D5,
// D32, D120): verify, login, demo, refresh and logout. The deployed site
// runs with COOKIE_SECURE on, and the other tests with it off.
import request = require('supertest');
import { describe, expect, it } from '@jest/globals';
import {
  buildApp,
  postSignUp,
  postVerify,
  setCookieLines,
  TEST_APP_ORIGIN,
  validBody,
  verifyBody,
} from './helpers';
import type { SentMail } from './fakes';
import { cookieValue } from './session';

/** Calls each route once, in order; its name and its Set-Cookie lines. */
async function everyLoginCookie(secureCookies: boolean) {
  const { app, mailer } = await buildApp({ secureCookies });
  await postSignUp(app, validBody);
  const { code } = mailer.sent[0] as SentMail;
  const post = (path: string) =>
    request(app).post(`/api/auth/${path}`).set('Origin', TEST_APP_ORIGIN);

  const verify = await postVerify(app, verifyBody(code));
  const login = await post('login').send({
    email: validBody.email,
    password: validBody.password,
  });
  const demo = await post('demo');
  // Refresh and logout need the refresh cookie the reply before them set.
  const sending = (res: request.Response) =>
    `refresh_token=${cookieValue(res, 'refresh_token')}`;
  const refresh = await post('refresh').set('Cookie', sending(login));
  const logout = await post('logout').set('Cookie', sending(refresh));
  // `Object.entries` = [name, response] pairs, so a failure names its route.
  return Object.entries({ verify, login, demo, refresh, logout }).map(
    ([route, res]) => {
      const lines = setCookieLines(res);
      const line = (name: string) =>
        `${route}: ${lines.find((c) => c.startsWith(`${name}=`)) ?? 'none'}`;
      return { access: line('access_token'), refresh: line('refresh_token') };
    },
  );
}

describe('the login cookies, on every route that sets them', () => {
  it('COOKIE_SECURE on: both are Secure, and each has its own path', async () => {
    for (const { access, refresh } of await everyLoginCookie(true)) {
      expect(access).toMatch(/; Secure/);
      expect(refresh).toMatch(/; Secure/);
      // The access cookie goes with every API call; the refresh cookie only
      // to the auth routes. `(;|$)` = the path ends there.
      expect(access).toMatch(/; Path=\/api(;|$)/);
      expect(refresh).toMatch(/; Path=\/api\/auth(;|$)/);
    }
  });

  it('COOKIE_SECURE off (plain HTTP in dev): neither is Secure', async () => {
    for (const { access, refresh } of await everyLoginCookie(false)) {
      expect(access).toMatch(/access_token=/); // set, so "not Secure" is real
      expect(refresh).toMatch(/refresh_token=/);
      expect(access).not.toMatch(/Secure/);
      expect(refresh).not.toMatch(/Secure/);
    }
  });
});
