// The demo against the real WebAssembly engine. Every amount in a caption must equal the
// engine's answer, which was also worked out by hand.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ASHA_PAID_AT, minutesUntilCash, questionFor, STEPS } from '../src/demo/script.ts';
import { handleKey, type Shortcuts } from '../src/demo/shortcuts.ts';
import { BrowserBackend } from '../src/engine/browser.ts';
import { Demo } from '../src/pages/Demo.tsx';
import { inProcessWorker } from './engine/inProcess.ts';

const create = () => new BrowserBackend(() => inProcessWorker());

function Where() {
  return <output data-testid="url">{useLocation().search}</output>;
}
function open(url = '/demo', createBackend = create) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Demo createBackend={createBackend} />
      <Where />
    </MemoryRouter>,
  );
}
const caption = () => document.querySelector('[aria-live="polite"]')!.textContent!;
const says = (text: string | RegExp) =>
  waitFor(() => expect(caption()).toEqual(typeof text === 'string' ? text : expect.stringMatching(text)), { timeout: 5000 });
const press = (key: string) => act(() => void fireEvent.keyDown(document.body, { key }));
const next = () => press('ArrowRight');

afterEach(() => vi.restoreAllMocks());

describe('the guided demo', () => {
  test('tells the story in eight steps with amounts from the engine', async () => {
    const { container } = open();
    await says('20,000 made-up accounts are paying each other.');
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    await next();
    await says('A caller tricks Asha into sending ₹50,000 to Mule 1.');
    await next();
    await says("₹30,000 goes to Mule 2. ₹900 is spent at Ravi's shop. Ravi pays his wholesaler ₹10,000. He has no idea.");
    await next();
    await says('Mule 2 withdraws ₹20,000.');
    // Before the report nothing on the page is orange.
    await screen.findByRole('group', { name: 'Mule 1, balance ₹19,100' });
    expect(container.querySelector('[data-stolen]')).toBeNull();
    expect(screen.getByText("The bank can't see anything yet.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Report the fraud' }));
    await says(/^The trail took [\d,]+ microseconds to find\.$/);
    await screen.findByRole('group', { name: 'Mule 1, hold ₹19,100 of ₹19,100' });
    await next();
    await says(
      "Freezing every account would lock ₹1,73,000. Holding only the stolen money locks ₹30,000, and Ravi's shop keeps running.",
    );
    await next();
    await says('Within 14 minutes, all ₹50,000 could still be held.');
    expect(screen.getByRole('slider')).toHaveValue('13');
    await waitFor(() => expect(screen.getByRole('group', { name: /^Mule 2, hold/ })).toHaveTextContent('₹30,000'));
    await next();
    await says(/^35 accounts, 3 reported payments, traced in [\d,]+ microseconds\.$/);
    expect(screen.getByRole('button', { name: 'Next step' })).toBeDisabled();
    expect(screen.getByTestId('url')).toHaveTextContent('?step=8');
  }, 30_000);

  test('opens at a step, changes rule from the keyboard and the slider asks about the past', async () => {
    open('/demo?step=6');
    await says(/locks ₹30,000/);
    await press('2'); // oldest money leaves first
    await says(/would lock ₹43,000\. Holding only the stolen money locks ₹35,000/);
    expect(screen.getByLabelText('Rule')).toHaveValue('oldest_first');
    await press('3');
    await says(/locks ₹32,857\.14/);
    await press('1');
    fireEvent.change(screen.getByRole('slider'), { target: { value: '5' } });
    await says(/locks ₹50,000/);
    fireEvent.change(screen.getByLabelText('Rule'), { target: { value: 'proportional' } });
    await says(/locks ₹50,000/);
  });

  test('has a table view, notes, presenter view and restart', async () => {
    open('/demo?step=5');
    await says(/microseconds/);
    fireEvent.click(screen.getByRole('button', { name: 'View as table' }));
    expect(await screen.findByRole('table', { name: 'Accounts the money reached' })).toBeInTheDocument();
    await press('n');
    expect(screen.getByText(STEPS[4].note)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
    expect(screen.queryByText(STEPS[4].note)).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Pages' })).toBeInTheDocument();
    await press('p');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
    expect(document.documentElement.style.fontSize).toBe('125%');
    await press('p');
    expect(document.documentElement.style.fontSize).toBe('');
    await press('2');
    await press('r');
    await says(/made-up accounts/);
    await next();
    await says(/A caller tricks/);
    expect(screen.getByLabelText('Rule')).toHaveValue('victims_first');
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }));
    await says(/made-up accounts/);
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await says(/made-up accounts/);
  });

  test('loses no key press when they arrive faster than the page redraws', async () => {
    open('/demo');
    await says(/made-up accounts/);
    act(() => {
      for (let i = 0; i < 5; i++) fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    });
    await says(/locks ₹30,000/);
    act(() => {
      for (let i = 0; i < 9; i++) fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    });
    await says(/made-up accounts/);
  });

  test('shows the list on a narrow screen', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 639px)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    open('/demo?step=5');
    expect(await screen.findByRole('list', { name: 'Trail, by layer' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  test('says so and offers a retry when the engine cannot load', async () => {
    const broken = () => new BrowserBackend(() => inProcessWorker(() => Promise.reject(new Error('no'))));
    open('/demo', broken);
    expect(await screen.findByRole('alert')).toHaveTextContent('The engine could not load.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  test('treats a nonsense step as step one', async () => {
    open('/demo?step=99');
    expect(screen.getByText('Step 1 of 8')).toBeInTheDocument();
  });
});

describe('shortcuts', () => {
  const spies = (): Shortcuts => ({
    next: vi.fn(), back: vi.fn(), rule: vi.fn(), restart: vi.fn(), presenter: vi.fn(), notes: vi.fn(),
  });
  const send = (on: Shortcuts, init: KeyboardEventInit, target: HTMLElement = document.body) => {
    const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(e, 'target', { value: target });
    handleKey(e, on);
    return e;
  };

  test.each([
    ['ArrowRight', 'next'], [' ', 'next'], ['ArrowLeft', 'back'], ['r', 'restart'], ['R', 'restart'],
    ['p', 'presenter'], ['n', 'notes'],
  ] as const)('%j does %s', (key, action) => {
    const on = spies();
    expect(send(on, { key }).defaultPrevented).toBe(true);
    expect(on[action]).toHaveBeenCalledOnce();
  });

  test('1 to 3 pick the rule', () => {
    const on = spies();
    for (const key of ['1', '2', '3']) send(on, { key });
    expect(vi.mocked(on.rule).mock.calls.flat()).toEqual(['victims_first', 'oldest_first', 'proportional']);
  });

  test('none fires while typing, with a modifier, or for other keys', () => {
    const on = spies();
    for (const field of ['input', 'select', 'textarea']) {
      for (const key of ['ArrowRight', ' ', 'r', 'p', 'n', '1']) send(on, { key }, document.createElement(field));
    }
    send(on, { key: 'r', ctrlKey: true });
    send(on, { key: 'r', metaKey: true });
    send(on, { key: 'p', altKey: true });
    send(on, { key: ' ' }, document.createElement('button'));
    send(on, { key: 'x' });
    for (const spy of Object.values(on)) expect(spy).not.toHaveBeenCalled();
  });
});

test('the questions follow the story in time', () => {
  expect(questionFor(1, 'victims_first', 20)).toBeNull();
  expect(questionFor(2, 'proportional', 20)).toMatchObject({ rule: 'victims_first', asOf: ASHA_PAID_AT });
  expect(questionFor(7, 'proportional', 13)).toMatchObject({ rule: 'proportional', asOf: ASHA_PAID_AT + 13 * 60_000 });
  expect(questionFor(8, 'oldest_first', 20)).toMatchObject({ story: 'ring' });
  const story = {
    reports: [{ paymentId: 1 }],
    payments: [{ id: 1, to: 5, ts: 0 }, { id: 2, to: 1, ts: 840_000 }],
  };
  expect(minutesUntilCash(story as never)).toBe(14);
  expect(STEPS[5].caption({ story: story as never, current: null })).toBe('…');
  expect(STEPS[7].caption({ story: story as never, current: null })).toBe('…');
});
