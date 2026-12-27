// D111, toned down (his ask, 2026-11-23): the Y2K theme keeps the
// system's mouse cursor, and only the ticker, the piggy and the "NEW!"
// badge still move.
import { getContrastRatio } from '@mui/material/styles';
import { expect, it } from 'vitest';
import { FLASH_SECONDS, MOVE_SECONDS } from './motion';
import { y2kTheme } from './themes';

it('keeps the system mouse cursor', () => {
  const baseline = JSON.stringify(y2kTheme.components?.MuiCssBaseline ?? {});
  expect(baseline).not.toContain('cursor');
});

it('moves only the ticker, the piggy and the NEW! badge', () => {
  expect(Object.keys(MOVE_SECONDS).sort()).toEqual(['piggy', 'ticker']);
  expect(Object.keys(FLASH_SECONDS)).toEqual(['newBadge']);
});

// The rule above looks at two lists; this one looks at the code, so a new
// `transition` in a component is seen too (WB-84, item 10).
const CODE = import.meta.glob<string>(['./*.ts', './*.tsx', '!./*.test.*'], { query: '?raw', import: 'default', eager: true });

it('no other file moves anything, and each one that does obeys "reduce motion"', () => {
  const moving = Object.entries(CODE).filter(([, code]) => /\b(transition|animation)\b\s*:|@keyframes|keyframes`/.test(code));
  expect(moving.map(([file]) => file).sort()).toEqual(['./AdGags.tsx', './BrandPanel.tsx', './Y2kParts.tsx', './classic.ts']);
  for (const [file, code] of moving) expect(code, file).toMatch(/prefers-reduced-motion|MOTION/);
});

// WCAG AA: 4.5 to 1 for normal text. Amounts, balances and field errors
// stand on the grey card or on a table's tinted row (WB-84, item 8).
it.each(['success', 'error', 'primary'] as const)('Y2K %s text is readable on the card and in the table', (name) => {
  for (const back of [y2kTheme.palette.background.paper, '#e0e0ff']) {
    expect(getContrastRatio(y2kTheme.palette[name].main, back), back).toBeGreaterThanOrEqual(4.5);
  }
});
