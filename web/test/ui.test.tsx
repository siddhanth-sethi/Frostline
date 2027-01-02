import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { Amount } from '../src/ui/Amount.tsx';
import { Button } from '../src/ui/Button.tsx';
import { Dash } from '../src/ui/Dash.tsx';
import { FileDrop, Select, TextArea, TextInput } from '../src/ui/fields.tsx';
import { LedgerTable } from '../src/ui/LedgerTable.tsx';
import { MarkBar } from '../src/ui/MarkBar.tsx';
import { Notice } from '../src/ui/Notice.tsx';
import { StepBar } from '../src/ui/StepBar.tsx';
import { ThemeChoice } from '../src/ui/ThemeChoice.tsx';

describe('Amount', () => {
  test('is marked as stolen only when asked and there is something', () => {
    const { container } = render(
      <>
        <Amount paise={17300000} />
        <Amount paise={90000} stolen />
        <Amount paise={0} stolen className="big-amount" />
      </>,
    );
    const spans = [...container.querySelectorAll('.amount')];
    expect(spans.map((s) => s.textContent)).toEqual(['₹1,73,000', '₹900', '₹0']);
    expect(spans.map((s) => s.getAttribute('data-stolen'))).toEqual([null, 'true', null]);
    expect(spans[2]).toHaveClass('big-amount');
  });
});

describe('MarkBar', () => {
  const fill = (stolen: number, balance: number) =>
    render(<MarkBar stolen={stolen} balance={balance} />).container.querySelector<HTMLElement>('.markbar-fill');

  test('shows nothing for zero', () => {
    expect(fill(0, 100)).toBeNull();
  });
  test('shows a full bar when all of it is stolen', () => {
    expect(fill(500, 500)!.style.width).toBe('100%');
    expect(fill(900, 500)!.style.width).toBe('100%');
    expect(fill(5, 0)!.style.width).toBe('100%');
  });
  test('keeps a tiny amount visible: the stylesheet gives any fill at least 3px', () => {
    const tiny = fill(1, 1_000_000)!;
    expect(tiny).toHaveClass('markbar-fill');
    expect(tiny.dataset.stolen).toBe('true');
  });
  test('can carry a label for screen readers', () => {
    render(<MarkBar stolen={1} balance={2} label="Half is stolen" grow />);
    expect(screen.getByRole('img', { name: 'Half is stolen' })).toBeInTheDocument();
  });
});

describe('inputs', () => {
  test('buttons do not submit forms by accident and report clicks', () => {
    const click = vi.fn();
    render(
      <Button variant="secondary" onClick={click}>
        Copy
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Copy' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass('btn', 'btn-secondary');
    fireEvent.click(button);
    expect(click).toHaveBeenCalledOnce();
  });

  test('labels name their controls, and errors describe them', () => {
    render(
      <>
        <Select label="Rule" defaultValue="b">
          <option value="a">A</option>
          <option value="b">B</option>
        </Select>
        <TextInput label="Complaint number" error="Too long" />
        <TextArea label="Your request" defaultValue="hello" />
      </>,
    );
    expect(screen.getByLabelText('Rule')).toHaveValue('b');
    const input = screen.getByLabelText('Complaint number');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Too long');
    expect(screen.getByLabelText('Your request')).toHaveValue('hello');
    expect(screen.getByLabelText('Rule')).not.toHaveAttribute('aria-invalid');
  });

  test('a file can be chosen or dropped', () => {
    const onFile = vi.fn();
    render(<FileDrop label="Statement" accept=".csv" onFile={onFile} />);
    const input = screen.getByLabelText('Statement');
    const file = new File(['a'], 'statement.csv');
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.drop(input.parentElement!, { dataTransfer: { files: [file] } });
    fireEvent.dragOver(input.parentElement!);
    fireEvent.drop(input.parentElement!, { dataTransfer: { files: [] } });
    fireEvent.change(input, { target: { files: [] } });
    expect(onFile).toHaveBeenCalledTimes(2);
    expect(onFile).toHaveBeenCalledWith(file);
  });
});

test('LedgerTable rules amounts to the right and washes rows that hold stolen money', () => {
  render(
    <LedgerTable
      caption="Accounts"
      columns={[{ head: 'Account' }, { head: 'Balance', numeric: true }]}
      rows={[
        { key: 1, cells: ['Mule 1', '₹19,100'], stolen: true },
        { key: 2, cells: ['Ravi', '₹8,900'] },
      ]}
    />,
  );
  const [, first, second] = screen.getAllByRole('row');
  expect(first).toHaveAttribute('data-stolen', 'true');
  expect(second).not.toHaveAttribute('data-stolen');
  expect(screen.getByRole('cell', { name: '₹8,900' })).toHaveClass('num');
  expect(screen.getByRole('table', { name: 'Accounts' })).toBeInTheDocument();
});

test('StepBar says where you are and stops at both ends', () => {
  const back = vi.fn();
  const next = vi.fn();
  const { rerender } = render(<StepBar step={1} total={8} title="A" caption="B" onBack={back} onNext={next} />);
  expect(screen.getByText('Step 1 of 8')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(next).toHaveBeenCalledOnce();
  rerender(<StepBar step={8} total={8} title="A" caption="B" onBack={back} onNext={next} />);
  expect(screen.getByRole('button', { name: 'Next step' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(back).toHaveBeenCalledOnce();
  expect(screen.getByText('B')).toHaveAttribute('aria-live', 'polite');
});

test('Notice carries its message and an icon', () => {
  const { container } = render(<Notice role="alert">These rows do not add up.</Notice>);
  expect(screen.getByRole('alert')).toHaveTextContent('These rows do not add up.');
  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

test('each kind of notice has its own icon, and an alert is a bad one unless told otherwise', () => {
  const { container } = render(
    <>
      <Notice>a</Notice>
      <Notice tone="good">b</Notice>
      <Notice tone="warn">c</Notice>
      <Notice role="alert">d</Notice>
    </>,
  );
  const notices = [...container.querySelectorAll('.notice')];
  expect(notices.map((n) => n.getAttribute('data-tone'))).toEqual(['info', 'good', 'warn', 'bad']);
  expect(new Set(notices.map((n) => n.querySelector('path')!.getAttribute('d'))).size).toBe(4);
});

test('a missing value is a dash to the eye and words to a screen reader', () => {
  const { container } = render(<Dash meaning="No target" />);
  expect(container.querySelector('[aria-hidden="true"]')).toHaveTextContent('—');
  expect(screen.getByText('No target')).toHaveClass('sr-note');
});

test('the theme is a named radio group that shows the saved choice and passes on a new one', () => {
  let saved = 'dark';
  const choose = vi.fn((next: string) => (saved = next));
  window.frostlineTheme = { choice: () => saved, choose };
  render(<ThemeChoice />);
  const group = screen.getByRole('group', { name: 'Theme' });
  const radios = within(group).getAllByRole<HTMLInputElement>('radio');
  expect(radios.map((r) => [r.value, r.checked])).toEqual([['light', false], ['dark', true], ['system', false]]);
  fireEvent.click(screen.getByRole('radio', { name: 'System' }));
  expect(choose).toHaveBeenCalledExactlyOnceWith('system');
  expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
  // Changed in another tab: the script says so.
  saved = 'light';
  fireEvent(window, new Event('frostline-theme'));
  expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
  delete window.frostlineTheme;
});

test('without the theme script the choice reads as System and still moves', () => {
  render(<ThemeChoice />);
  expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
  expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
});
