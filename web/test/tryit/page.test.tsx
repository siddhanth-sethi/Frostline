// The Try it page with the real engine, and its checks run in this process.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { resolve } from 'node:path';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BrowserBackend } from '../../src/engine/browser.ts';
import { Try, type TryProps } from '../../src/pages/Try.tsx';
import { Checks, type ChecksWorker } from '../../src/tryit/Checks.tsx';
import { randomCase } from '../../src/tryit/random.ts';
import { serveChecks, type CheckReply } from '../../src/tryit/serve.ts';
import createEngineModule from '../../src/wasm/frostline.js';
import { inProcessWorker } from '../engine/inProcess.ts';

const createBackend = () => new BrowserBackend(() => inProcessWorker());
const checksWorker = (): ChecksWorker => {
  const handle = serveChecks(
    () => createEngineModule({ locateFile: () => resolve('src/wasm/frostline.wasm') }),
    (data: CheckReply) => worker.onmessage?.({ data }),
  );
  const worker: ChecksWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (request) => void handle(request),
    terminate: () => {},
  };
  return worker;
};

const open = (props: TryProps = {}) =>
  render(
    <MemoryRouter initialEntries={['/try']}>
      <Try createBackend={createBackend} createWorker={checksWorker} {...props} />
    </MemoryRouter>,
  );
afterEach(() => vi.unstubAllGlobals());

const row = (name: string) => within(screen.getByRole('group', { name }));
const type = (group: string, label: string, value: string) =>
  fireEvent.change(row(group).getByLabelText(label, { exact: true }), { target: { value } });
const totals = () => screen.getByRole('region', { name: 'Totals' }).textContent;
const holds = () =>
  within(screen.getByRole('table', { name: 'Accounts the money reached' }))
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent);
const answered = () => screen.findByTestId('measured', {}, { timeout: 20_000 });

test("starts with Ravi's story, and says the engine worked it out and how long it took", async () => {
  open();
  expect((await answered()).textContent).toMatch(
    /^Calculated by the C\+\+ engine in your browser in [\d,]+ microseconds\.$/,
  );
  expect(totals()).toBe('Freeze every account₹18,900Hold only the stolen₹900Withdrawn₹0');
  expect(holds()).toEqual(["Ravi's shop1₹8,900Nothing", 'Wholesaler2₹10,000Hold ₹900']);
  expect(screen.getByRole('group', { name: 'Wholesaler, hold ₹900 of ₹10,000' })).toBeInTheDocument();
  expect(screen.getByText('None of the stolen money reached: Buyer.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Try it' })).toHaveAttribute('aria-current', 'page');
});

test('each rule gives its own answer from the same payments', async () => {
  open();
  await answered();
  fireEvent.click(screen.getByRole('radio', { name: 'Oldest money leaves first' }));
  // Oldest first, the 900 never leaves the shop, so the wholesaler is not among the accounts reached.
  await waitFor(() => expect(holds()).toEqual(["Ravi's shop1₹8,900Hold ₹900"]));
  expect(screen.getByText('None of the stolen money reached: Buyer, Wholesaler.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Every payment carries the same mix' }));
  await waitFor(() => expect(holds()[0]).toBe("Ravi's shop1₹8,900Hold ₹423.81"), { timeout: 5000 });
  expect(holds()[1]).toBe('Wholesaler2₹10,000Hold ₹476.19');
});

test('changed, added and removed rows are worked out again', async () => {
  open();
  await answered();
  type('Payment 2', 'Amount (₹)', '18,500');
  await waitFor(() => expect(holds()[1]).toBe('Wholesaler2₹18,500Hold ₹900'));

  fireEvent.click(screen.getByRole('button', { name: 'Add a payment' }));
  expect(row('Payment 3').getByLabelText('From')).toHaveFocus();
  expect(row('Payment 3').getByLabelText('Time')).toHaveValue('10:31');
  expect(screen.getByText('One row is not finished and is left out.')).toBeInTheDocument();
  type('Payment 3', 'From', 'Wholesaler');
  type('Payment 3', 'To', 'Cash');
  type('Payment 3', 'Amount (₹)', '18,500');
  await waitFor(() => expect(totals()).toContain('Withdrawn₹900'));

  fireEvent.click(screen.getByRole('button', { name: 'Remove payment 3' }));
  expect(screen.getByRole('button', { name: 'Add a payment' })).toHaveFocus();
  await waitFor(() => expect(totals()).toContain('Withdrawn₹0'));

  fireEvent.click(screen.getByRole('button', { name: 'Add a balance' }));
  expect(row('Opening balance 3').getByLabelText('Account')).toHaveFocus();
  type('Opening balance 3', 'Account', 'Wholesaler');
  type('Opening balance 3', 'Amount (₹)', '100');
  await waitFor(() => expect(holds()[1]).toBe('Wholesaler2₹18,600Hold ₹900'));
  fireEvent.click(screen.getByRole('button', { name: 'Remove opening balance 3' }));
  await waitFor(() => expect(holds()[1]).toBe('Wholesaler2₹18,500Hold ₹900'));
});

test('any payment can be marked as stolen, and with none there is nothing to hold', async () => {
  open();
  await answered();
  fireEvent.click(row('Payment 1').getByRole('checkbox', { name: 'Stolen' }));
  expect(screen.getByText('Mark at least one payment as stolen to see what to hold.')).toBeInTheDocument();
  expect(screen.queryByTestId('measured')).toBeNull();
  fireEvent.click(row('Payment 2').getByRole('checkbox', { name: 'Stolen' }));
  await waitFor(() => expect(totals()).toContain('Hold only the stolen₹10,000'));
  fireEvent.click(row('Payment 1').getByRole('checkbox', { name: 'Stolen' }));
  await waitFor(() => expect(screen.getByTestId('measured')).toBeInTheDocument());
  expect(row('Payment 1').getByRole('checkbox', { name: 'Stolen' }).closest('li')).toHaveAttribute('data-stolen', 'true');
});

test('a mistake is said beside its field and in a list that goes to it', async () => {
  open();
  await answered();
  type('Payment 1', 'Amount (₹)', '901');
  expect(row('Payment 1').getByRole('alert')).toHaveTextContent('Buyer has ₹900 at 10:00, not enough to pay ₹901.');
  expect(screen.queryByTestId('measured')).toBeNull();
  type('Payment 2', 'To', "ravi's shop");
  type('Opening balance 2', 'Amount (₹)', 'lots');
  const summary = within(screen.getByRole('region', { name: 'Fix these first' }));
  expect(summary.getAllByRole('link').map((a) => a.textContent)).toEqual([
    'Opening balance 2: Enter an amount like 900 or 1,250.50.',
    'Payment 2: A payment needs two different accounts.',
    // With the buyer's balance unread, nothing can be paid out of it.
    'Payment 1: Buyer has ₹0 at 10:00, not enough to pay ₹901.',
  ]);
  fireEvent.click(summary.getByRole('link', { name: /two different accounts/ }));
  expect(row('Payment 2').getByLabelText('To')).toHaveFocus();
});

test('Surprise me shows its seed, Reset brings the story back', async () => {
  vi.stubGlobal('crypto', { getRandomValues: (a: Uint32Array) => ((a[0] = 41), a) });
  open();
  await answered();
  fireEvent.click(screen.getByRole('radio', { name: 'Oldest money leaves first' }));
  fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }));
  expect(screen.getByText('Random example, seed 42.')).toBeInTheDocument();
  expect(row('Payment 1').getByRole('checkbox', { name: 'Stolen' })).toBeChecked();
  expect(screen.queryByDisplayValue('Wholesaler')).toBeNull();
  await answered();
  // Once changed it is no longer that seed's example.
  type('Payment 1', 'Time', '08:00');
  expect(screen.queryByText(/Random example/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(row('Payment 2').getByLabelText('To')).toHaveValue('Wholesaler');
  expect(screen.getByRole('radio', { name: "Victims' money leaves first" })).toBeChecked();
  await waitFor(() => expect(totals()).toContain('Hold only the stolen₹900'));
});

test('stops at fifty payments', async () => {
  open();
  await answered();
  const add = screen.getByRole('button', { name: 'Add a payment' });
  for (let i = 0; i < 48; i++) fireEvent.click(add);
  expect(screen.getAllByRole('group', { name: /^Payment \d+$/ })).toHaveLength(50);
  expect(add).toBeDisabled();
  expect(screen.getByText('That is the most this page takes.')).toBeInTheDocument();
}, 60_000);

test('nothing typed is saved or sent', async () => {
  const sent = vi.fn();
  vi.stubGlobal('fetch', sent);
  open();
  await answered();
  type('Payment 1', 'From', 'Somebody private');
  expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, '']);
  expect(sent).not.toHaveBeenCalled();
});

test('links to the code, the tests, the test runs and how to run the server', () => {
  open();
  const code = within(screen.getByRole('region', { name: 'Check the code too' }));
  expect(code.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
    'https://github.com/siddhanth-sethi/Frostline/tree/main/engine/src',
    'https://github.com/siddhanth-sethi/Frostline/tree/main/engine/tests',
    'https://github.com/siddhanth-sethi/Frostline/actions',
    'https://github.com/siddhanth-sethi/Frostline/blob/main/web/src/tryit/replay.ts',
    '/lab',
  ]);
  expect(code.getByText(/git clone/)).toHaveTextContent('&& cd Frostline make up');
});

describe('the random checks', () => {
  const run = () => fireEvent.click(screen.getByRole('button', { name: 'Run 1,000 random checks' }));

  test('all 1,000 match, with the seed shown and changeable', async () => {
    render(<Checks createWorker={checksWorker} />);
    expect(screen.getByLabelText('Seed')).toHaveValue('2027');
    fireEvent.change(screen.getByLabelText('Seed'), { target: { value: '12' } });
    run();
    await waitFor(() => expect(screen.getByTestId('checks-count')).toHaveTextContent('1,000 of 1,000 matched'), {
      timeout: 30_000,
    });
    expect(screen.getByText('Seed 12. Finished.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1,000 of 1,000 matched, seed 12.');
    expect(screen.queryByTestId('mismatch')).toBeNull();
  }, 60_000);

  test('a seed that is not a number cannot be run', () => {
    render(<Checks createWorker={checksWorker} />);
    fireEvent.change(screen.getByLabelText('Seed'), { target: { value: 'seven' } });
    expect(screen.getByRole('button', { name: 'Run 1,000 random checks' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number of up to nine digits.');
  });

  /** A worker that answers whatever the test wants. */
  const scripted = () => {
    const worker: ChecksWorker = { onmessage: null, onerror: null, postMessage: vi.fn(), terminate: vi.fn() };
    return worker;
  };

  test('counts as they go, and shows a case that does not match', () => {
    const worker = scripted();
    render(<Checks createWorker={() => worker} />);
    run();
    act(() => worker.onmessage!({ data: { done: 250, matched: 250, total: 1000 } }));
    expect(screen.getByTestId('checks-count')).toHaveTextContent('250 of 250 matched');
    expect(screen.getByRole('button', { name: 'Run 1,000 random checks' })).toBeDisabled();
    const c = randomCase(2027, 416);
    act(() =>
      worker.onmessage!({
        data: {
          done: 1000,
          matched: 999,
          total: 1000,
          failure: {
            check: 417,
            rule: 'proportional',
            case: c,
            differences: [{ what: 'To hold', account: 102, engine: 90_001, simple: 90_000 }],
          },
        },
      }),
    );
    expect(screen.getByTestId('checks-count')).toHaveTextContent('999 of 1,000 matched');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Check 417 with seed 2027 did not match, under "Every payment carries the same mix".',
    );
    const differs = screen.getByRole('table', { name: 'Where the two answers differ' });
    expect(within(differs).getAllByRole('row')[1]).toHaveTextContent('To hold, Account B₹900.01₹900');
    const payments = screen.getByRole('table', { name: /^The payments of this case/ });
    expect(within(payments).getAllByRole('row')).toHaveLength(c.payments.length + 1);
  });

  test('says so when the checks cannot run, and stops the old run when started again', () => {
    const workers: ChecksWorker[] = [];
    const { unmount } = render(<Checks createWorker={() => (workers.push(scripted()), workers.at(-1)!)} />);
    run();
    act(() => workers[0].onmessage!({ data: { error: 'engine_load_failed' } }));
    expect(screen.getByRole('alert')).toHaveTextContent('The checks could not run.');
    run();
    expect(workers[0].terminate).toHaveBeenCalled();
    act(() => workers[1].onerror!(new Event('error')));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    unmount();
    expect(workers[1].terminate).toHaveBeenCalled();
  });

  test('says so where there are no workers at all', () => {
    render(
      <Checks
        createWorker={() => {
          throw new Error('no workers');
        }}
      />,
    );
    run();
    expect(screen.getByRole('alert')).toHaveTextContent('The checks could not run.');
  });
});

test('says so and offers a retry when the engine cannot load', async () => {
  open({ createBackend: () => new BrowserBackend(() => inProcessWorker(() => Promise.reject(new Error('no')))) });
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('The engine could not load.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});
