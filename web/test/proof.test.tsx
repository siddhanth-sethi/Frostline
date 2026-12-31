import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { BrowserBackend } from '../src/engine/browser.ts';
import { Proof } from '../src/pages/Proof.tsx';
import { Benchmarks } from '../src/proof/Benchmarks.tsx';
import { inProcessWorker } from './engine/inProcess.ts';

const create = () => new BrowserBackend(() => inProcessWorker());
const open = (createBackend = create) =>
  render(
    <MemoryRouter>
      <Proof createBackend={createBackend} />
    </MemoryRouter>,
  );
afterEach(() => vi.unstubAllGlobals());

const rows = (name: RegExp, within_: HTMLElement = document.body) =>
  within(within(within_).getAllByRole('table', { name })[0])
    .getAllByRole('row')
    .map((r) => r.textContent);

test('shows the official answer beside the engine answer, row by row', async () => {
  open();
  await screen.findByRole('heading', { name: /Example 1/ });
  expect(rows(/Example 1.*left in the account/)).toEqual([
    'VictimOfficial answerOur answerMatch',
    'A₹0₹0✓ matches',
    'B₹8,000₹8,000✓ matches',
    'C₹1,50,000₹1,50,000✓ matches',
  ]);
  expect(rows(/Example 2.*left in the account/)[1]).toBe('V₹69,446.97₹69,446.97✓ matches');
  expect(rows(/Example 1.*first holds/)).toEqual([
    'VictimFirst holdCorrect share',
    'A₹97,000₹0',
    'B₹58,000₹8,000',
    'C₹3,873₹1,50,000',
  ]);
  expect(screen.getByRole('link', { name: /Annexure V/ })).toHaveAttribute('href', expect.stringContaining('.pdf'));
});

test('switching to oldest first shows 8,873 where the official answer is 8,000', async () => {
  open();
  await screen.findByRole('heading', { name: /Example 1/ });
  fireEvent.change(screen.getByLabelText('Rule'), { target: { value: 'oldest_first' } });
  expect(rows(/Example 1/, screen.getByTestId('other-rule'))[2]).toBe('B₹8,000₹8,873✗ differs');
});

test('offers to try again when the engine cannot load', async () => {
  let loads = 0;
  const broken = () =>
    new BrowserBackend(() => {
      loads++;
      return inProcessWorker(() => Promise.reject(new Error('no')));
    });
  open(broken);
  expect(await screen.findByRole('alert')).toHaveTextContent('could not load');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(loads).toBe(2));
});

test('shows benchmarks only when the file was built in, with the machine they came from', async () => {
  const file = {
    date: '2027-01-01',
    commit: 'abc1234',
    machine: { cpu: 'Some CPU', cores: 8, memory: '16 GB', disk: 'SSD', os: 'Linux' },
    results: [{ name: 'Durable ingest', value: '1/s', target: '2/s', met: false }, { name: 'Cluster', value: '3/s' }],
  };
  const fetch = vi.fn(async () => ({ ok: true, json: async () => file }));
  vi.stubGlobal('fetch', fetch);
  const { container, unmount } = render(<Benchmarks present={false} />);
  expect(container).toBeEmptyDOMElement();
  expect(fetch).not.toHaveBeenCalled();
  unmount();
  render(<Benchmarks present />);
  expect(await screen.findByRole('table', { name: 'Server benchmarks' })).toHaveTextContent('Durable ingest1/s2/s (missed)Cluster3/s');
  expect(screen.getByText(/Some CPU, 8 cores/)).toBeInTheDocument();
});

test('stays quiet if the benchmarks file cannot be read', async () => {
  const fetch = vi.fn(async () => Promise.reject(new Error('offline')));
  vi.stubGlobal('fetch', fetch);
  const { container } = render(<Benchmarks present />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
