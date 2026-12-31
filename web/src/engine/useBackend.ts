// One engine per page. It is stopped when the page is left.
import { useCallback, useEffect, useState } from 'react';
import { BrowserBackend } from './browser.ts';

export type BackendFactory = () => BrowserBackend;
const defaultFactory: BackendFactory = () => new BrowserBackend();

export function useBackend(create: BackendFactory = defaultFactory) {
  const [attempt, setAttempt] = useState(0);
  const [backend, setBackend] = useState<BrowserBackend | null>(null);

  useEffect(() => {
    const made = create();
    setBackend(made);
    return () => made.dispose();
  }, [create, attempt]);

  /** Starts a fresh engine, after one failed to load. */
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { backend, retry };
}
