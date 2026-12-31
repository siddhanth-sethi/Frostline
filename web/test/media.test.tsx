import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useMediaQuery } from '../src/lib/useMediaQuery.ts';

afterEach(() => vi.unstubAllGlobals());

test('follows the query as the window changes, and lets go when unmounted', () => {
  let matches = false;
  const listeners = new Set<() => void>();
  const matchMedia = vi.fn((query: string) => ({
    get matches() {
      return matches && query === '(max-width: 759px)';
    },
    addEventListener: (type: string, fn: () => void) => type === 'change' && listeners.add(fn),
    removeEventListener: (type: string, fn: () => void) => type === 'change' && listeners.delete(fn),
  }));
  vi.stubGlobal('matchMedia', matchMedia);
  const hook = renderHook(() => useMediaQuery('(max-width: 759px)'));
  expect(hook.result.current).toBe(false);
  act(() => {
    matches = true;
    listeners.forEach((fn) => fn());
  });
  expect(hook.result.current).toBe(true);
  hook.unmount();
  expect(listeners.size).toBe(0);
});

test('is true from the start when the query already matches', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  const seen: boolean[] = [];
  renderHook(() => seen.push(useMediaQuery('x')));
  expect(seen[0]).toBe(true);
});

test('is false where there is no matchMedia', () => {
  vi.stubGlobal('matchMedia', undefined);
  expect(renderHook(() => useMediaQuery('x')).result.current).toBe(false);
});
