// Runs before each page test file. Testing Library's `findBy...` and
// `waitFor` give up after 1 s; on a busy machine a page can take longer
// with nothing wrong (4 of 155 tests, 2026-12-27). They still return at
// once when the page is ready, so a passing test is no slower.
import { configure } from '@testing-library/react';

// `vi.waitFor` has no such setting: each call passes its own 5_000.
configure({ asyncUtilTimeout: 5_000 });
