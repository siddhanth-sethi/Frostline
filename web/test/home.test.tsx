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
  expect(screen.getByRole('link', { name: 'Run the demo' })).toHaveAttribute('href', '/demo');
  expect(screen.getByRole('link', { name: 'Check a frozen account' })).toHaveAttribute('href', '/check');
  expect(screen.getByRole('link', { name: 'engine/src/trace.cpp' })).toHaveAttribute(
    'href',
    'https://github.com/siddhanth-sethi/frostline/blob/main/engine/src/trace.cpp',
  );
  expect(screen.getByText('Simulated data. Not connected to UPI or any bank.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', 'https://www.linkedin.com/in/siddhanthsethi1105');
  expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', 'https://github.com/siddhanth-sethi/frostline');
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Freeze the stolen money, not the whole account.');
  expect(screen.getByText(/how deep the ground freezes/)).toHaveTextContent(
    "In winter, the frost line is how deep the ground freezes. Here, it's how much of an account to freeze.",
  );
});

test('still reads when the engine cannot load', async () => {
  open(() => new BrowserBackend(() => inProcessWorker(() => Promise.reject(new Error('no')))));
  expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Oldest money/ })).toBeDisabled();
});
