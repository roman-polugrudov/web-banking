// Shared setup for the server tests (D81). Every test builds a fresh app with
// a fresh in-memory store, a fake mailer, a fake clock and throwaway secrets.

// `import request = require('supertest')` = the CommonJS way to import a
// module that uses `module.exports` (the project compiles to CommonJS, D87).
// supertest sends fake HTTP requests to the app without a real network port.
import request = require('supertest');
// `expect` = Jest's assertion function: `expect(x).toBe(y)` fails the test
// when x is not y. `@jest/globals` gives it as an explicit import.
import { expect } from '@jest/globals';
// Types only (`import type`): they describe shapes, nothing is loaded.
import type { Express } from 'express';
import { createApp, type ChatModel, type Deps } from '../src/app';
import type { Assistant } from '../src/assistant/run';
import type { Config } from '../src/config';
import type { CallSettings } from '../src/config-calls';
import type { ScoreSink } from '../src/scores';
import { createSockets } from '../src/sockets';
import { FakeClock, FakeMailer, type SentMail } from './fakes';
import { fileStore } from './mongo';

/** The app's origin in tests (D7): `.test` is a reserved name, never real. */
export const TEST_APP_ORIGIN = 'https://app.bank.test';

/** Throwaway config (D70). Never real keys; add new Config fields here. */
// A `function` that is not exported: only this file uses it.
function testConfig(): Config {
  // Fake keys that are long enough to pass the 32-character rule.
  return {
    passcodeKey: 'test-only-passcode-key-0123456789-abcdefghijklmnop',
    jwtSecret: 'test-only-jwt-secret-9876543210-ZYXWVUTSRQPONMLKJIHG',
    secureCookies: false,
    // WB-46: a light Argon2 cost (1 MiB, 1 pass), so parallel tests stay
    // under Jest's 5 s limit. Production sets none: OWASP's 19 MiB, 2 passes.
    passwordCost: { memoryCost: 1024, timeCost: 1 },
    // D7: the one origin CORS and the Origin check allow.
    appOrigin: TEST_APP_ORIGIN,
  };
}

// Builds one complete test setup: the app plus the fakes the test can inspect.
// No return type: TypeScript infers it from the object returned below.
// `overrides` = config fields a test changes (e.g. `appOrigin`).
// `chat` = a fake model and its rules; absent = chat is off (D143).
// `scores` = where votes' scores go; absent = tracing is off (D160).
// `assistant` = builds POST /chat's assistant on this app's bank; absent =
// it is off and the FAQ bot answers (D177).
// `calls` = our JaaS account; absent = calls are off (D203).
export async function buildApp(
  overrides: Partial<Config> = {},
  chat?: ChatModel,
  scores?: ScoreSink,
  assistant?: (bank: Pick<Deps, 'store' | 'clock' | 'notifier'>) => Assistant,
  calls?: CallSettings,
) {
  // Fresh fakes for every call, so tests do not share state.
  const mailer = new FakeMailer();
  const clock = new FakeClock();
  const { connection, store } = await fileStore();
  // A fresh app = empty collections. `deleteMany`, not a drop, keeps the
  // indexes, so the unique email index is there from the first test.
  await Promise.all(
    Object.values(connection.collections).map((c) => c.deleteMany({})),
  );
  const config = { ...testConfig(), ...overrides };
  // D131: the real Socket.IO server, not listening. Only a socket test
  // attaches it to a server (sockets.test.ts); for the rest it is idle.
  const sockets = createSockets({ config, clock });
  // `: Express` = a type annotation on the variable.
  const app: Express = createApp({
    store,
    mailer,
    clock,
    config,
    notifier: sockets.notifier,
    chat,
    scores,
    assistant: assistant?.({ store, clock, notifier: sockets.notifier }),
    calls,
  });
  // Return the app and the fakes, so the test can check them.
  return { app, mailer, clock, store, sockets };
}

// A valid sign-up body used by many tests. `export const` = shared value.
export const validBody = {
  email: 'dana@example.com',
  password: 'correct horse battery',
  phone: '+972501234567',
};

// Sends a sign-up request to the app. `body: unknown` = any value, so tests
// can also send bad bodies.
export function postSignUp(app: Express, body: unknown) {
  // supertest chain: pick the method and path, then attach the body.
  return request(app)
    .post('/api/auth/signup')
    // `body as object` = a type assertion; `.send` wants an object.
    .send(body as object);
}

// Same idea for the verify endpoint.
export function postVerify(app: Express, body: unknown) {
  return request(app)
    .post('/api/auth/verify')
    .send(body as object);
}

/** POST /api/auth/verify with a raw string body sent as JSON. */
// Sends text as-is (for testing malformed JSON), with the JSON header set.
export function postVerifyRaw(app: Express, raw: string) {
  return request(app)
    .post('/api/auth/verify')
    // `.set(name, value)` sets one HTTP header.
    .set('Content-Type', 'application/json')
    .send(raw);
}

// Same idea for the resend endpoint.
export function postResend(app: Express, body: unknown) {
  return request(app)
    .post('/api/auth/passcode/resend')
    .send(body as object);
}

// The verify body for the valid email and password, with a given code.
// `{ email: validBody.email, ... }` reads the shared sample values.
export function verifyBody(passcode: string) {
  return { email: validBody.email, passcode, password: validBody.password };
}

/**
 * A 6-digit code that is not `code` (offsets 1..999999 give distinct codes).
 */
// `offset = 1` is a default value. `% 1_000_000` wraps the number around
// to stay six digits. `padStart(6, '0')` adds leading zeros.
export function wrongCode(code: string, offset = 1): string {
  return String((Number(code) + offset) % 1_000_000).padStart(6, '0');
}

/**
 * A fresh app with `validBody` signed up; returns the app, fakes and the mailed
 * code.
 */
// Builds an app and signs up one user. `expect(...)` checks the 201 status.
export async function signedUpApp(chat?: ChatModel) {
  const built = await buildApp({}, chat);
  expect((await postSignUp(built.app, validBody)).status).toBe(201);
  // `as SentMail` = tell TypeScript the first sent mail has that shape.
  // `...built` copies the fields; `code` is the passcode from that mail.
  return { ...built, code: (built.mailer.sent[0] as SentMail).code };
}

/** A fresh app with `validBody` signed up and verified (a verified account). */
// Signs up, then verifies the code from the mail; returns the same parts.
export async function verifiedApp(chat?: ChatModel) {
  const built = await signedUpApp(chat);
  expect((await postVerify(built.app, verifyBody(built.code))).status).toBe(
    200,
  );
  return built;
}

/**
 * The `Error` schema (D9, D29): `code` and `message`; `details` only with
 * VALIDATION_FAILED.
 */
// Checks that a reply is an error of the right status and code. `void` = no
// return value; it only asserts.
export function expectError(
  res: request.Response,
  status: number,
  code: string,
): void {
  // Each `expect` line is one check; the test fails on the first mismatch.
  expect(res.status).toBe(status);
  // Errors must be JSON.
  expect(res.headers['content-type']).toMatch(/application\/json/);
  // `Record<string, unknown>` = an object with text keys, any value type.
  const body = res.body as Record<string, unknown>;
  expect(body.code).toBe(code);
  expect(typeof body.message).toBe('string');
  // Only validation errors carry `details`; others must not.
  if (code === 'VALIDATION_FAILED') {
    // `Array.isArray` = true when the value is an array.
    expect(Array.isArray(body.details)).toBe(true);
  } else {
    // `Object.keys(...).sort()` lists the field names in order; they must be
    // exactly code and message.
    expect(Object.keys(body).sort()).toEqual(['code', 'message']);
  }
}

// Returns the list of field names that failed validation, sorted.
export function detailFields(res: request.Response): string[] {
  // `as Array<{ field: string }>` = tell TypeScript the shape of details.
  return (res.body.details as Array<{ field: string }>)
    .map((d) => d.field)
    .sort();
}

// Checks a reply has this status and body `{ email }` exactly.
export function expectEmailOnly(
  res: request.Response,
  status: number,
  email: string,
): void {
  expect(res.status).toBe(status);
  // `toEqual` = deep equality: same keys and values.
  expect(res.body).toEqual({ email });
}

/** `Retry-After`: whole seconds, at least 1 and at most the 60 s window. */
// `toMatch(/^\d+$/)` = the header is only digits. `\d` = a digit.
export function expectRetryAfter(res: request.Response): void {
  expect(res.headers['retry-after']).toMatch(/^\d+$/);
  // `Number(...)` converts the header text to a number.
  const seconds = Number(res.headers['retry-after']);
  expect(seconds).toBeGreaterThanOrEqual(1);
  expect(seconds).toBeLessThanOrEqual(60);
}

/**
 * The raw `Set-Cookie` header lines of a response (empty when there are none).
 */
// Reads the Set-Cookie header. It can be one string, a list, or missing.
export function setCookieLines(res: request.Response): string[] {
  // `as unknown` = we do not yet know its shape; checked below.
  const raw = res.headers['set-cookie'] as unknown;
  // Nested ternary: a list -> copy it as text; one text -> wrap it in a list;
  // anything else -> an empty list.
  return Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === 'string'
      ? [raw]
      : [];
}
