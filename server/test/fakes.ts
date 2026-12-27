// The two fakes every test app gets (D81): a mailer that records its mails,
// and a clock the test moves by hand. helpers.ts puts them in the app.

import type { Clock } from '../src/clock';
import type { Mailer } from '../src/mailer';
import type { CallTopic } from '../src/store/store';

// A type alias: a name for the shape `{ to, code }`. `export` lets other test
// files use it.
export type SentMail = { to: string; code: string };

/** A mailer that records each mail and can be told to fail. */
// `implements Mailer` = this class must have every method the Mailer shape
// lists. The compiler checks it.
export class FakeMailer implements Mailer {
  /** Every mail the "server" sent successfully, in order. */
  // `readonly` = the array itself is never replaced; its contents can change.
  // `SentMail[]` = an array of { to, code } objects.
  readonly sent: SentMail[] = [];
  /** How many times `sendPasscode` was called, failed calls included. */
  // A plain number field, starting at 0.
  calls = 0;

  // `private` = only this class uses it. A queue of errors to throw next.
  private failures: Error[] = [];

  // Same signature as the real mailer; it records instead of sending.
  async sendPasscode(to: string, code: string): Promise<void> {
    // `+= 1` adds one to the call count.
    this.calls += 1;
    // `.shift()` removes and returns the first queued failure (or undefined).
    const failure = this.failures.shift();
    if (failure) {
      // A queued failure: throw it, so the caller sees a failed send.
      throw failure;
    }
    // Otherwise record the mail, as if it was delivered.
    this.sent.push({ to, code });
  }

  /** Every mailed link to a call (D205), in order. */
  readonly invites: { to: string; topic: CallTopic; link: string }[] = [];

  async sendCallInvite(to: string, topic: CallTopic, link: string): Promise<void> {
    const failure = this.failures.shift();
    if (failure) throw failure;
    this.invites.push({ to, topic, link });
  }

  /** The next send rejects with `error` (and is not recorded). */
  // The default value `new Error(...)` is used when no argument is given.
  failNextSend(error: Error = new Error('fake mailer failure')): void {
    // `.push` adds the error to the end of the queue.
    this.failures.push(error);
  }
}

/** A clock whose time the test advances, so time limits run without waiting. */
// `implements Clock` = must provide `now()`.
export class FakeClock implements Clock {
  // `new Date('...').getTime()` = the fixed start moment in milliseconds.
  // In the far future on purpose: mongod's TTL monitor uses the real
  // clock, so an `expiresAt` in the real past could vanish mid-test.
  private current = new Date('2100-01-01T12:00:00.000Z').getTime();

  // Returns a Date for the fake current time.
  now(): Date {
    return new Date(this.current);
  }

  // Moves the fake time forward by `ms` milliseconds.
  advance(ms: number): void {
    this.current += ms;
  }
}
