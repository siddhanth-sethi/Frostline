import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Checks, Columns } from '../../src/checker/ui/Columns.tsx';

test('each guessed column sits in a select that can be changed or cleared', () => {
  const onChange = vi.fn();
  render(<Columns headers={['Date', '', 'Balance']} mapping={{ date: 0, balance: 2 }} onChange={onChange} />);
  expect(screen.getByLabelText('Date')).toHaveValue('0');
  expect(screen.getByLabelText('Debit (money out)')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Debit (money out)'), { target: { value: '1' } });
  expect(onChange).toHaveBeenLastCalledWith({ date: 0, balance: 2, debit: 1 });
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith({ balance: 2 });
  expect(screen.getAllByRole('option', { name: 'Column 2' }).length).toBeGreaterThan(0);
});

test('lists rows that fail, the first twenty and how many more', () => {
  const mismatches = Array.from({ length: 23 }, (_, i) => i + 2);
  render(<Checks built={{ ok: false, error: "These rows don't add up.", problems: [{ line: 4, reason: 'No balance.' }], mismatches }} />);
  expect(screen.getByRole('alert')).toHaveTextContent("These rows don't add up.");
  const items = screen.getAllByRole('listitem').map((li) => li.textContent);
  expect(items[0]).toBe('Line 4: No balance.');
  expect(items.at(-1)).toBe('and 3 more');
});

test('says what was read', () => {
  const statement = { entries: [], opening: 0, balance: 0, problems: [], mismatches: [], reversed: true };
  render(<Checks built={{ ok: true, statement }} />);
  expect(screen.getByRole('status')).toHaveTextContent('0 rows read. The file listed the newest first');
  expect(screen.queryByRole('list')).toBeNull();
});
