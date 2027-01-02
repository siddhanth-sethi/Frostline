// The whole checker page, with the real parser and engine.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { BrowserBackend } from '../../src/engine/browser.ts';
import { Check } from '../../src/pages/Check.tsx';
import { inProcessWorker } from '../engine/inProcess.ts';
import { inProcessParser } from './inProcess.ts';

const createBackend = () => new BrowserBackend(() => inProcessWorker());
const open = () =>
  render(
    <MemoryRouter>
      <Check createBackend={createBackend} createParser={inProcessParser} />
    </MemoryRouter>,
  );
afterEach(() => vi.restoreAllMocks());

const trySample = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Try it with a sample' }));
  return screen.findByRole('list', { name: 'Incoming payments' });
};
const pickDisputed = async () => {
  const list = await trySample();
  fireEvent.click(within(list).getByRole('checkbox', { name: /700000000003/ }));
  await screen.findByRole('heading', { name: '3. Result' });
};
const paste = (text: string) => {
  fireEvent.change(screen.getByLabelText(/paste the rows/), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Read these rows' }));
};

test('sample, pick, result, request: hold 900 and release 11,550', async () => {
  const { container } = open();
  await pickDisputed();
  expect(screen.getByText('Ask to hold').nextSibling).toHaveTextContent('₹900');
  expect(screen.getByText('Ask to release').nextSibling).toHaveTextContent('₹11,550');
  expect(screen.getByTestId('range')).toHaveTextContent(
    'Depending on the rule, between ₹0 and ₹900 of the disputed money is still in this account.',
  );
  const letter = screen.getByLabelText<HTMLTextAreaElement>(/Your request\. Edit/);
  expect(letter.value).toContain('limited to ₹900');
  fireEvent.change(screen.getByLabelText(/Last 4 digits/), { target: { value: '4821' } });
  fireEvent.change(screen.getByLabelText(/Complaint number/), { target: { value: 'C-1' } });
  await waitFor(() => expect(letter.value).toContain('account ending 4821. Complaint number: C-1.'));
  expect(screen.getByTestId('printed-letter').textContent).toBe(letter.value);
  expect(screen.getAllByText(/not legal advice/).length).toBeGreaterThan(0);
  // Nothing is kept in the browser. The theme is the one thing the site may save.
  expect(Object.keys(localStorage).filter((key) => key !== 'frostline-theme')).toEqual([]);
  expect(sessionStorage.length).toBe(0);
  expect(container.querySelector('img')).toBeNull();
});

test('a smaller disputed amount changes the figures, and a wrong one is refused', async () => {
  open();
  await pickDisputed();
  const amount = screen.getByLabelText(/bank says is disputed/);
  fireEvent.change(amount, { target: { value: '400' } });
  await waitFor(() => expect(screen.getByText('Ask to hold').nextSibling).toHaveTextContent('₹400'));
  fireEvent.change(amount, { target: { value: '901' } });
  expect(await screen.findByText('Enter an amount up to the credit itself.')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: '3. Result' })).toBeNull();
  fireEvent.change(screen.getByLabelText(/Last 4 digits/), { target: { value: '12' } });
  expect(screen.getByText('Enter four digits, or leave it empty.')).toBeInTheDocument();
});

test('says so when the whole balance is within the disputed amount', async () => {
  open();
  paste('Date,Narration,Debit,Credit,Balance\n1/1/2026,in,,5000,5000\n2/1/2026,out,3800,,1200');
  const list = await screen.findByRole('list', { name: 'Incoming payments' });
  fireEvent.click(within(list).getByRole('checkbox'));
  expect(await screen.findByText(/doesn't support releasing any of it/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/Your request\. Edit/)).toBeNull();
});

test('shows markup in a description as plain text', async () => {
  const { container } = open();
  paste('Date,Narration,Debit,Credit,Balance\n1/1/2026,<img src=x onerror=alert(1)>,,5,5');
  const list = await screen.findByRole('list', { name: 'Incoming payments' });
  expect(list).toHaveTextContent('<img src=x onerror=alert(1)>');
  expect(container.querySelector('img')).toBeNull();
});

test('searching narrows the list but keeps what is picked', async () => {
  open();
  const list = await trySample();
  fireEvent.click(within(list).getByRole('checkbox', { name: /700000000003/ }));
  fireEvent.change(screen.getByLabelText(/Search incoming/), { target: { value: '1,150' } });
  expect(within(list).getAllByRole('checkbox')).toHaveLength(2);
  fireEvent.click(within(list).getByRole('checkbox', { name: /700000000003/ }));
  expect(within(list).getAllByRole('checkbox')).toHaveLength(1);
});

test('shows fifty of a long list and says how many more', async () => {
  open();
  const rows = Array.from({ length: 80 }, (_, i) => `1/1/2026,sale,,1,${i + 1}`).join('\n');
  paste(`Date,Narration,Debit,Credit,Balance\n${rows}`);
  const list = await screen.findByRole('list', { name: 'Incoming payments' });
  expect(within(list).getAllByRole('checkbox')).toHaveLength(50);
  expect(screen.getByText('30 more. Search to narrow them down.')).toBeInTheDocument();
});

test('a wrong column can be put right, and a bad paste is explained', async () => {
  open();
  paste('nothing useful');
  expect(await screen.findByRole('alert')).toHaveTextContent('column headings');
  paste('Date,Narration,Paid,Got,Balance\n1/1/2026,in,,5,5\n2/1/2026,out,2,,3');
  await screen.findByRole('alert');
  fireEvent.change(screen.getByLabelText('Debit (money out)'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Credit (money in)'), { target: { value: '3' } });
  expect(await screen.findByRole('list', { name: 'Incoming payments' })).toHaveTextContent('1 Jan 2026 · in · ₹5');
});

test('start again, and leaving the page, forget everything', async () => {
  open();
  await pickDisputed();
  fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
  expect(screen.queryByRole('list', { name: 'Incoming payments' })).toBeNull();
  await pickDisputed();
  fireEvent(window, new Event('pagehide'));
  expect(screen.queryByRole('heading', { name: '3. Result' })).toBeNull();
  expect(screen.getByLabelText(/paste the rows/)).toHaveValue('');
});

test('copies the letter, or says it could not, and prints', async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const print = vi.fn();
  vi.stubGlobal('print', print);
  open();
  await pickDisputed();
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  expect(await screen.findByText('Copied.')).toBeInTheDocument();
  expect(writeText.mock.calls[0][0]).toContain('To the Branch Manager');
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  expect(await screen.findByText(/Copying did not work/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Print or save as PDF' }));
  expect(print).toHaveBeenCalled();
  vi.unstubAllGlobals();
});

test('reads a chosen file', async () => {
  open();
  const file = new File(['Date,Narration,Debit,Credit,Balance\n1/1/2026,from a file,,5,5'], 's.csv');
  fireEvent.change(screen.getByLabelText(/Statement file/), { target: { files: [file] } });
  expect(await screen.findByRole('list', { name: 'Incoming payments' })).toHaveTextContent('from a file');
});

test('lists what needs fixing, and each line goes to its field', async () => {
  open();
  await pickDisputed();
  expect(screen.queryByRole('heading', { name: 'Fix these first' })).toBeNull();
  fireEvent.change(screen.getByLabelText(/bank says is disputed/), { target: { value: '901' } });
  fireEvent.change(screen.getByLabelText(/Last 4 digits/), { target: { value: '12' } });
  const summary = screen.getByRole('region', { name: 'Fix these first' });
  const [amount, digits] = within(summary).getAllByRole('link');
  expect(amount).toHaveTextContent(/^Disputed amount on .+: Enter an amount up to the credit itself\.$/);
  fireEvent.click(amount);
  expect(screen.getByLabelText(/bank says is disputed/)).toHaveFocus();
  fireEvent.click(digits);
  expect(screen.getByLabelText(/Last 4 digits/)).toHaveFocus();
});

test('a file that cannot be read is listed too', async () => {
  open();
  paste('nothing useful');
  const summary = await screen.findByRole('region', { name: 'Fix these first' });
  fireEvent.click(within(summary).getAllByRole('link')[0]);
  expect(screen.getByLabelText(/Statement file/)).toHaveFocus();
});

test('shows what was entered, with a link back to change each part', async () => {
  const { container } = open();
  await pickDisputed();
  const entries = () => [...container.querySelectorAll('.entries > div')].map((d) => d.textContent);
  expect(entries().slice(2)).toEqual(['Account endingLeft outEdit account ending', 'Complaint numberLeft outEdit complaint number']);
  expect(entries()[1]).toMatch(/^Disputed payment.+₹900Edit disputed payment$/);
  fireEvent.change(screen.getByLabelText(/Last 4 digits/), { target: { value: '4821' } });
  expect(entries()[2]).toBe('Account ending4821Edit account ending');
  for (const [name, field] of [
    ['Edit statement', /Statement file/],
    ['Edit disputed payment', /700000000003/],
    ['Edit account ending', /Last 4 digits/],
    ['Edit complaint number', /Complaint number/],
  ] as const) {
    fireEvent.click(screen.getByRole('link', { name }));
    expect(screen.getByLabelText(field)).toHaveFocus();
  }
});
