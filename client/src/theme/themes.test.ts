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

// The rule above looks at two lists; this one looks at the code of every
// page, so a new CSS `transition` or `animation` is seen too (WB-84, item
// 10). It can't see a timer; Y2kCalm.test.tsx covers the ads' timers.
const CODE = import.meta.glob<string>(['../**/*.ts', '../**/*.tsx', '!../**/*.test.*'], { query: '?raw', import: 'default', eager: true });
const MOVES = /\b(?:transition|animation)(?:Name|Property)?\s*:(?!\s*'none')|\.animate\(/g;

/** The text of the `{ ... }` around `at`, and what stands before it. */
function around(code: string, at: number) {
  let start = at;
  for (let depth = 1; depth > 0 && start > 0; ) {
    start -= 1;
    if (code[start] === '}') depth += 1;
    if (code[start] === '{') depth -= 1;
  }
  let end = at;
  for (let depth = 1; depth > 0 && end < code.length; end += 1) {
    if (code[end] === '{') depth += 1;
    if (code[end] === '}') depth -= 1;
  }
  return { before: code.slice(0, start).trimEnd(), inside: code.slice(start, end) };
}

/** Every movement in a file, as [its line, whether "reduce motion" stops it]. */
function moves(source: string): [string, boolean][] {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/ .*$/gm, ''); // no comments
  return [...code.matchAll(MOVES)].map(({ index }) => {
    const { before, inside } = around(code, index);
    const line = code.slice(code.lastIndexOf('\n', index) + 1, code.indexOf('\n', index)).trim();
    return [line, before.endsWith('[MOTION]:') || inside.includes('...CALM')];
  });
}

it('no other file moves anything, and "reduce motion" stops each movement', () => {
  const moving = Object.entries(CODE).map(([file, code]) => ({ file, found: moves(code) })).filter(({ found }) => found.length > 0);
  expect(moving.map(({ file }) => file.split('/').at(-1)).sort()).toEqual(['AdGags.tsx', 'BrandPanel.tsx', 'Y2kParts.tsx', 'classic.ts']);
  expect(moving.flatMap(({ found }) => found).filter(([, calm]) => !calm)).toEqual([]);
});

it.each(['AdGags.tsx', 'Y2kParts.tsx', 'classic.ts'])('the check itself: %s without its guard is caught', (name) => {
  const code = Object.entries(CODE).find(([file]) => file.endsWith(`/${name}`))![1];
  const bare = code.replaceAll('...CALM', '').replaceAll('[MOTION]:', "'&':");
  expect(moves(bare).some(([, calm]) => !calm)).toBe(true);
});

// WCAG AA: 4.5 to 1 for normal text. Amounts, balances and field errors
// stand on the grey card or on a table's tinted row (WB-84, item 8).
it.each(['success', 'error', 'primary'] as const)('Y2K %s text is readable on the card and in the table', (name) => {
  for (const back of [y2kTheme.palette.background.paper, '#e0e0ff']) {
    expect(getContrastRatio(y2kTheme.palette[name].main, back), back).toBeGreaterThanOrEqual(4.5);
  }
});
