import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { BrowserBackend, type WorkerLike } from '../src/engine/browser.ts';
import type { Reply } from '../src/engine/types.ts';
import { Proof } from '../src/pages/Proof.tsx';

// A stand-in for the engine. The real one is covered in test/engine and the browser tests.
function scripted(answer: (method: string, args: unknown[]) => unknown): WorkerLike {
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate: () => {},
    postMessage: ({ id, method, args }) =>
      queueMicrotask(() => {
        try {
          worker.onmessage?.({ data: { id, result: answer(method, args) } as Reply });
        } catch (e) {
          worker.onmessage?.({ data: { id, error: (e as Error).message } });
        }
      }),
  };
  return worker;
}

const official = () => {
  let example = 1;
  return new BrowserBackend(() =>
    scripted((method, args) => {
      if (method === 'runScenario') example = args[0] === 'official-1' ? 1 : 2;
      if (method === 'trace') {
        const byReport = example === 1 ? [0, 800000, 15000000] : [6944697, 3128882, 4069508, 4069508, 1];
        return { accounts: [{ no: example === 1 ? 920001 : 930001, byReport }] };
      }
      if (method === 'account') return { balance: 1 };
      if (method === 'firstHolds') return (args[1] as number[]).map((_, i) => i * 100);
      return null;
    }),
  );
};

test('shows the official answer beside ours, and marks each row', async () => {
  render(<Proof createBackend={official} />);
  const first = await screen.findByRole('heading', { name: /Example 1/ });
  const rows = within(first.parentElement!).getAllByRole('row');
  expect(rows[2]).toHaveTextContent('B₹8,000₹8,000✓ matches₹0');
  expect(screen.getByRole('link', { name: /Annexure V/ })).toHaveAttribute('href', expect.stringContaining('.pdf'));
  // A wrong answer would be shown as wrong: the stand-in gets one victim of example 2 wrong.
  expect(screen.getAllByText('✗ differs')).toHaveLength(1);
});

test('offers to try again when the engine cannot load', async () => {
  let loads = 0;
  const failing = () =>
    new BrowserBackend(() =>
      scripted(() => {
        loads++;
        throw new Error('engine_load_failed');
      }),
    );
  render(<Proof createBackend={failing} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('could not load');
  const before = loads;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(loads).toBeGreaterThan(before));
});
