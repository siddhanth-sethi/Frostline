import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, test } from 'vitest';
import { BrowserBackend } from '../src/engine/browser.ts';
import { layers } from '../src/home/StolenBlock.tsx';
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

test('the block shows the stolen and the untouched money, both from the engine', async () => {
  const { container } = open();
  const block = await screen.findByRole('img', { name: /A block standing for ₹1,73,000/ });
  expect(block).toHaveAccessibleName(
    'A block standing for ₹1,73,000 in the accounts the scam touched. ' +
      'The middle layer, ₹30,000, is stolen. The layers above and below it, ₹1,43,000, are not.',
  );
  const [stolen, rest] = [...container.querySelectorAll('.block-legend li')];
  expect(stolen).toHaveTextContent('Stolen, hold this₹30,000');
  expect(stolen).toHaveAttribute('data-stolen', 'true');
  expect(rest).toHaveTextContent('Not stolen, leave it alone₹1,43,000');
  expect(rest).not.toHaveAttribute('data-stolen');
  // Only the middle layer is marked, and only it stays where it is.
  expect([...block.querySelectorAll('.slab')].map((s) => s.getAttribute('data-stolen'))).toEqual([null, 'true', null]);
});

test('layer heights are in proportion to the amounts', () => {
  const [top, middle, bottom] = layers({ all: 17_300_000, stolen: 3_000_000 });
  const whole = top.thickness + middle.thickness + bottom.thickness;
  expect(middle.thickness / whole).toBeCloseTo(30 / 173, 10);
  expect((top.thickness + bottom.thickness) / whole).toBeCloseTo(143 / 173, 10);
  expect(top.thickness).toBe(bottom.thickness);
  // One block: each layer starts where the one above it ends.
  expect(middle.y).toBeCloseTo(top.y + top.thickness, 10);
  expect(bottom.y).toBeCloseTo(middle.y + middle.thickness, 10);
  expect(layers({ all: 0, stolen: 0 })[1].thickness).toBe(0);
});

test('the slider starts at 42, pulls the outer layers apart and resets', async () => {
  const { container } = open();
  const slider = await screen.findByRole('slider', { name: 'Pull out the stolen money' });
  await screen.findByRole('img', { name: /₹1,73,000/ });
  expect(slider).toHaveValue('42');
  const moves = () => [...container.querySelectorAll<SVGElement>('.slab')].map((s) => s.style.transform);
  // Drawn bottom first: bottom, middle, top.
  expect(moves()[1]).toBe('translate(0px)'); // the middle layer has not moved
  fireEvent.change(slider, { target: { value: '100' } });
  expect(moves()).toEqual(['translate(-82px, 81px)', 'translate(0px)', 'translate(82px, -81px)']);
  expect(container.querySelector('output')).toHaveTextContent('100');
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(slider).toHaveValue('42');
});

test('with no engine the block offers no controls that do nothing', () => {
  open(() => new BrowserBackend(() => inProcessWorker(() => Promise.reject(new Error('no')))));
  expect(screen.queryByRole('slider')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
});
