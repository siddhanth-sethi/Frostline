import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Many tests wait for the real engine to load and answer. On a busy machine that can pass the
// default second; a wait still ends as soon as what it looks for is there.
configure({ asyncUtilTimeout: 20_000 });

afterEach(cleanup);
