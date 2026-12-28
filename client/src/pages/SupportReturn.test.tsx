// A return to a call that support already joined once (WB-231; D210).
//   npx vitest run --config vitest.pages.config.ts src/pages/SupportReturn.test.tsx
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CALL, jitsi, resetJitsi } from '../test-calls';
import { button, timed, wait } from '../test-support';
import type { Answer } from '../test-utils';

vi.mock('../api/jitsi', async (original) => ({
  ...(await original<object>()), ...(await import('../test-calls')).fakeJitsi,
}));
vi.mock('../auth/Notices', async () => (await import('../test-calls')).fakeNotices);

beforeEach(resetJitsi);
afterEach(cleanup);

describe('A return to a call that support left', () => {
  // Support joined before, dropped, and may never come back (WB-231).
  const { answerWithinSeconds: _, ...open60 } = CALL.body as Record<string, unknown>;
  const RETURN: Answer = { status: 201, body: { ...open60, rejoinWithinSeconds: 600 } };

  it('a return to a call that support left: it ends when support can no longer come back', async () => {
    await timed(async () => {
      await wait(659);
      expect(jitsi.opened[1]?.disposed).toBe(false);
      await wait(1);
      expect(jitsi.opened[1]?.disposed).toBe(true);
      expect(screen.getByText(/Support can't come back to this call/)).toBeTruthy();
      expect(screen.queryByText(/Nobody could answer/)).toBeNull(); // somebody did
      expect(button().disabled).toBe(false); // a new call, the same topic
    }, RETURN);
  });

  it('support joined the first call too: the return still ends (the first join is forgotten)', async () => {
    const joins = () => act(() => jitsi.opened[0]?.fire.participantJoined?.({ displayName: 'Support' }));
    await timed(async () => {
      await wait(660);
      expect(screen.getByText(/Support can't come back to this call/)).toBeTruthy();
      expect(jitsi.opened[1]?.disposed).toBe(true);
    }, RETURN, joins);
  });

  it('the customer left that call: the page does not claim to know how it ended', async () => {
    await timed(async () => {
      act(() => jitsi.opened[1]?.fire.readyToClose?.());
      await wait(660);
      expect(screen.getByText(/may be over by now/)).toBeTruthy();
      expect(screen.queryByText(/Support can't come back/)).toBeNull();
    }, RETURN);
  });

  it('support is still in the room: the talk goes on past that time', async () => {
    await timed(async () => {
      act(() => jitsi.opened[1]?.fire.participantJoined?.({ displayName: 'Support' }));
      await wait(5000);
      expect(jitsi.opened[1]?.disposed).toBe(false);
    }, RETURN);
  });
});
