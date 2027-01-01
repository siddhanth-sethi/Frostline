import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, test } from 'vitest';
import { BrowserBackend } from '../src/engine/browser.ts';
import { Home } from '../src/pages/Home.tsx';
import { inProcessWorker } from './engine/inProcess.ts';

const open = (createBackend = () => new BrowserBackend(() => inProcessWorker())) =>
  render(
    <MemoryRouter>
      <Home createBackend={createBackend} />
    </MemoryRouter>,
  );

test('the three rules give 0, 900 and about 424 for the same passbook', async () => {
  open();
  const answer = screen.getByTestId('passbook-answer');
  expect(answer).toHaveTextContent('Pick a rule.');
  const button = (name: RegExp) => screen.getByRole('button', { name });
  await waitFor(() => expect(button(/Victims' money/)).toBeEnabled());
  for (const [name, shown] of [
    [/Victims' money/, '₹0 is stolen.'],
    [/Oldest money/, '₹900 is stolen.'],
    [/same mix/, '₹424 is stolen.'],
  ] as const) {
    fireEvent.click(button(name));
    expect(answer).toHaveTextContent(shown);
    expect(button(name)).toHaveAttribute('aria-pressed', 'true');
  }
});

test('shows the official example, the links and where the data comes from', async () => {
  open();
  const table = await screen.findByRole('table', { name: /Official example 1/ });
  expect(within(table).getAllByRole('row')[2]).toHaveTextContent('B₹58,000₹8,000');
  expect(screen.getByRole('link', { name: 'Check an account' })).toHaveAttribute('href', '/check');
  expect(screen.getByRole('link', { name: 'engine/src/trace.cpp' })).toHaveAttribute(
    'href',
    'https://github.com/siddhanth-sethi/Frostline/blob/main/engine/src/trace.cpp',
  );
  expect(screen.getByText('Simulated data. Not connected to UPI or any bank.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', 'https://www.linkedin.com/in/siddhanthsethi1105');
  expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', 'https://github.com/siddhanth-sethi/Frostline');
});

test('opens with the heading, what it does, two buttons and what it is built with', () => {
  open();
  const opening = screen.getByRole('heading', { level: 1 }).parentElement!;
  expect([...opening.querySelectorAll('h1 > span.block')].map((line) => line.textContent)).toEqual([
    'Every rupee has a trail.',
    'Frostline follows it.',
  ]);
  expect([...opening.querySelectorAll(':scope > p')].map((p) => p.textContent)).toEqual([
    "A single fraudulent payment can put an innocent person's entire bank balance at risk.",
    'Frostline is a high-performance fraud-tracing engine. It follows stolen money across simulated UPI payments and works out how much to hold in each account.',
    'Trace the fraud. Protect the innocent.',
    'Built in C++ · Powered by WebAssembly · Matches both official Home Ministry examples',
  ]);
  expect([...opening.querySelectorAll('strong')].map((b) => b.textContent)).toEqual([
    'Trace the fraud. Protect the innocent.',
    'C++',
    'WebAssembly',
    'official Home Ministry examples',
  ]);
  const links = within(opening).getAllByRole('link');
  expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.className])).toEqual([
    ['Run the demo →', '/demo', 'btn btn-primary'],
    ['Explore the proof', '/proof', 'btn btn-secondary'],
  ]);
});

test('still reads when the engine cannot load', async () => {
  open(() => new BrowserBackend(() => inProcessWorker(() => Promise.reject(new Error('no')))));
  expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Oldest money/ })).toBeDisabled();
});
