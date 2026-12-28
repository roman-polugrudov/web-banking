// The transfer's own money rules, called on the store directly: breaking
// them on purpose turned no test red (the mutation run and its review, D216).
// A rule is checked by what it protects: the balances and the records.

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { Types, type Connection } from 'mongoose';
import { newVersion, type Store, type Transfer } from '../src/store/store';
import { fileStore } from './mongo';

const FROM = 'guard-from@example.com';
const TO = 'guard-to@example.com';
const OTHER = 'guard-other@example.com';
const PENDING = 'guard-pending@example.com'; // signed up, never verified
const START = 100_000;

let connection: Connection;
let store: Store;

const transfer = (more: Partial<Transfer> = {}): Transfer => ({
  id: new Types.ObjectId().toHexString(),
  fromEmail: FROM,
  toEmail: TO,
  amountAgorot: 100,
  createdAt: new Date(),
  ...more,
});

/** Every balance, and how many transfers are recorded. */
async function money() {
  const accounts = await Promise.all([FROM, TO, OTHER, PENDING].map((e) => store.getAccount(e)));
  return {
    balances: accounts.map((a) => a?.balanceAgorot),
    records: await connection.collection('transfers').countDocuments(),
  };
}
const UNTOUCHED = { balances: [START, START, START, START], records: 0 };

beforeEach(async () => {
  ({ connection, store } = await fileStore());
  for (const name of ['accounts', 'transfers', 'idempotencykeys'])
    await connection.collection(name).deleteMany({});
  for (const email of [FROM, TO, OTHER, PENDING]) {
    const account = { email, verified: email !== PENDING, balanceAgorot: START, version: newVersion() };
    expect(await store.swapAccount(email, undefined, account)).toBe(true);
  }
});

describe('mongo store: what a transfer refuses by itself (D4, D15)', () => {
  it.each<[string, Partial<Transfer>]>([
    ['zero', { amountAgorot: 0 }],
    ['a negative amount, which would take the receiver’s money', { amountAgorot: -100 }],
    ['half an agora', { amountAgorot: 10.5 }],
    ['the sender as the receiver', { toEmail: FROM }],
    ['a sender with no verified account', { fromEmail: PENDING }],
  ])('%s: an error, and no money moves', async (_name, more) => {
    await expect(store.transfer(transfer(more))).rejects.toThrow(/^transfer: /);
    expect(await money()).toEqual(UNTOUCHED);
  });

  it('the same key for another receiver: refused, never answered as paid (D64)', async () => {
    expect(await store.transfer(transfer(), 'key-1')).toBe('done');
    expect(await store.transfer(transfer({ toEmail: OTHER }), 'key-1')).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await money()).toEqual({ balances: [START - 100, START + 100, START, START], records: 1 });
  });

  it("a key belongs to its sender: another sender's same key pays too (D64)", async () => {
    expect(await store.transfer(transfer(), 'key-1')).toBe('done');
    // Were the key looked up alone, this would answer with the first
    // sender's transfer, and the second one's money would never move.
    expect(await store.transfer(transfer({ fromEmail: OTHER }), 'key-1')).toBe('done');
    expect(await money()).toEqual({ balances: [START - 100, START + 200, START - 100, START], records: 2 });
  });

  it('a refusal does not use up its key: with money in the account, the same key pays (D64)', async () => {
    const big = { amountAgorot: START + 50 };
    expect(await store.transfer(transfer(big), 'key-1')).toBe('INSUFFICIENT_FUNDS');
    expect(await store.transfer(transfer({ fromEmail: OTHER, toEmail: FROM }))).toBe('done');
    expect(await store.transfer(transfer(big), 'key-1')).toBe('done');
    expect((await money()).balances).toEqual([50, START + START + 50, START - 100, START]);
  });

  it('a transfer makes older copies of both accounts stale: writing one back loses', async () => {
    // Else a write that read the account before the transfer, such as a
    // sign-up's, would put the old balance back.
    const before = await Promise.all([FROM, TO].map((email) => store.getAccount(email)));
    expect(await store.transfer(transfer())).toBe('done');
    for (const old of before) expect(await store.swapAccount(old!.email, old, old)).toBe(false);
    expect((await money()).balances).toEqual([START - 100, START + 100, START, START]);
  });
});

describe('mongo store: a transfer is all or nothing (D15)', () => {
  // The database refuses the last write, the key's record.
  const refuseKeys = (validator: object) =>
    connection.db!.command({ collMod: 'idempotencykeys', validator });
  afterEach(async () => {
    await refuseKeys({});
  });

  it('its last write fails: the debit, the credit and the record are undone', async () => {
    await refuseKeys({ key: { $ne: 'key-refused' } });
    await expect(store.transfer(transfer(), 'key-refused')).rejects.toThrow(/validation/i);
    expect(await money()).toEqual(UNTOUCHED);
  });
});
