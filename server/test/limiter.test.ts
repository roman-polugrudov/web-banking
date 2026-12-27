// The attempt counter behind every limit (D10, D69, D101), on the store.
// The limits' own tests read the counts; this one reads what is stored.

import { expect, it } from '@jest/globals';
import { AttemptLimiter } from '../src/services/limiter';
import { fileStore } from './mongo';

it('an attempt is stored until its window ends: gone earlier, a limit would stop counting', async () => {
  const { connection, store } = await fileStore();
  const now = Date.parse('2100-01-01T12:00:00.000Z');
  const minute = 60_000;
  await new AttemptLimiter(store, 'test:', 1, 15 * minute).take('key', now);
  const row = await connection.collection('loginattempts').findOne({ key: 'test:key' });
  expect(row).toMatchObject({ at: new Date(now), expiresAt: new Date(now + 15 * minute) });
});
