import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import type { TraceResult } from '../src/engine/types.ts';
import { AccountTable } from '../src/trail/AccountTable.tsx';
import { Trail, TrailList } from '../src/trail/Trail.tsx';

const result: TraceResult = {
  rule: 'victims_first',
  asOf: null,
  reports: [{ paymentId: 1, followed: 5000000, held: 1910000, withdrawn: 2000000 }],
  accounts: [
    { no: 900001, layer: 1, balance: 1910000, received: 5000000, stolen: 1910000, byReport: [1910000] },
    { no: 900003, layer: 2, balance: 890000, received: 90000, stolen: 0, byReport: [0] },
  ],
  payments: [
    { id: 1, from: 900000, to: 900001, amount: 5000000, ts: 1, stolen: 5000000, byReport: [5000000] },
    { id: 3, from: 900001, to: 900003, amount: 90000, ts: 2, stolen: 90000, byReport: [90000] },
    { id: 5, from: 900001, to: 1, amount: 2500000, ts: 3, stolen: 2000000, byReport: [2000000] },
  ],
  totals: { followed: 5000000, held: 1910000, withdrawn: 2000000, balances: 2800000 },
  events: 4,
  truncated: false,
};

describe('Trail', () => {
  test('says what to hold in each box, in words as well as in orange', () => {
    const { container } = render(<Trail result={result} marked />);
    expect(screen.getByRole('group', { name: 'Mule 1, hold ₹19,100 of ₹19,100' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: "Ravi's shop, nothing to hold" })).toHaveTextContent('Nothing to hold');
    expect(screen.getByRole('group', { name: 'Asha, reported ₹50,000' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Withdrawn as cash, ₹20,000 stolen' })).toBeInTheDocument();
    expect(container.querySelectorAll('path.trail-line[data-stolen="true"]')).toHaveLength(3);
  });

  test('shows nothing in orange before the report', () => {
    const { container } = render(<Trail result={result} marked={false} />);
    expect(container.querySelector('[data-stolen]')).toBeNull();
    expect(screen.getByRole('group', { name: 'Mule 1, balance ₹19,100' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Asha, paid ₹50,000' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Withdrawn as cash, ₹25,000' })).toBeInTheDocument();
  });

  test('dims the lines that do not touch the box being looked at', () => {
    const { container } = render(<Trail result={result} marked />);
    const dimmed = () => [...container.querySelectorAll('path[data-dim]')].map((p) => p.getAttribute('data-edge'));
    const shop = screen.getByRole('group', { name: /Ravi's shop/ });
    fireEvent.mouseEnter(shop);
    expect(dimmed()).toEqual(['a900000-a900001', 'a900001-cash']);
    fireEvent.mouseLeave(shop);
    expect(dimmed()).toEqual([]);
    fireEvent.focus(screen.getByRole('group', { name: /Asha/ }));
    expect(dimmed()).toEqual(['a900001-a900003', 'a900001-cash']);
    fireEvent.blur(screen.getByRole('group', { name: /Asha/ }));
    expect(dimmed()).toEqual([]);
  });

  test('draws one layer at a time, 350 ms each, when asked to', () => {
    const { container } = render(<Trail result={result} marked animate />);
    const delay = (selector: string) => container.querySelector<HTMLElement>(selector)!.style.animationDelay;
    expect(delay('path[data-edge="a900000-a900001"]')).toBe('0ms');
    expect(delay('path[data-edge="a900001-a900003"]')).toBe('350ms');
    expect(delay('[data-node="a900003"]')).toBe('350ms');
    expect(container.querySelector('[data-node="a900003"] .markbar-grow')).not.toBeNull();
  });
});

test('TrailList shows the same trail by layer for narrow screens', () => {
  render(<TrailList result={result} marked />);
  const items = screen.getAllByRole('listitem');
  expect(items.map((li) => li.style.marginLeft)).toEqual(['0px', '16px', '32px', '48px']);
  expect(items[1]).toHaveTextContent('Mule 1 layer 1Hold ₹19,100 of ₹19,100');
});

test('AccountTable lists every account with its hold', () => {
  const { rerender } = render(<AccountTable result={result} marked />);
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('Mule 11₹19,100Hold ₹19,100');
  expect(screen.getAllByRole('row')[2]).toHaveTextContent('Nothing');
  rerender(<AccountTable result={result} marked={false} />);
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('Not known yet');
});
