// @vitest-environment node
// public/theme.js, run against a small stand-in for the browser.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const source = readFileSync('public/theme.js', 'utf8');

function start({ stored, dark = false, broken = false }: { stored?: string; dark?: boolean; broken?: boolean } = {}) {
  const saved = new Map<string, string>(stored === undefined ? [] : [['frostline-theme', stored]]);
  const attributes: Record<string, string> = {};
  const listeners: Record<string, (e: unknown) => void> = {};
  const system = {
    matches: dark,
    addEventListener: (_: string, fn: () => void) => (listeners.system = fn),
  };
  const window = {
    frostlineTheme: undefined as undefined | { choice(): string; choose(next: string): void },
    matchMedia: () => system,
    addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] = fn),
    dispatchEvent: () => true,
    localStorage: {
      getItem: (key: string) => {
        if (broken) throw new Error('blocked');
        return saved.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (broken) throw new Error('blocked');
        saved.set(key, value);
      },
    },
  };
  const document = { documentElement: { setAttribute: (name: string, value: string) => (attributes[name] = value) } };
  new Function('window', 'document', 'localStorage', source)(window, document, window.localStorage);
  return {
    theme: () => attributes['data-theme'],
    choice: () => window.frostlineTheme!.choice(),
    choose: (next: string) => window.frostlineTheme!.choose(next),
    saved,
    systemTurns(on: boolean) {
      system.matches = on;
      listeners.system(undefined);
    },
    otherTab: (key: string | null, newValue: string | null) => listeners.storage({ key, newValue }),
  };
}

describe('the theme', () => {
  test('follows the system until told otherwise, and saves nothing by itself', () => {
    const page = start({ dark: true });
    expect([page.choice(), page.theme()]).toEqual(['system', 'dark']);
    page.systemTurns(false);
    expect(page.theme()).toBe('light');
    expect(page.saved.size).toBe(0);
  });

  test('is set from the saved choice straight away', () => {
    expect(start({ stored: 'dark' }).theme()).toBe('dark');
    expect(start({ stored: 'light', dark: true }).theme()).toBe('light');
    const odd = start({ stored: 'purple', dark: true });
    expect([odd.choice(), odd.theme()]).toEqual(['system', 'dark']);
  });

  test('saves a choice under its one key, and a chosen theme ignores the system', () => {
    const page = start();
    page.choose('dark');
    expect([...page.saved]).toEqual([['frostline-theme', 'dark']]);
    page.systemTurns(true);
    page.systemTurns(false);
    expect(page.theme()).toBe('dark');
    page.choose('system');
    expect([page.choice(), page.theme(), page.saved.get('frostline-theme')]).toEqual(['system', 'light', 'system']);
  });

  test('follows a change made in another tab, and no other key', () => {
    const page = start();
    page.otherTab('frostline-theme', 'dark');
    expect(page.theme()).toBe('dark');
    page.otherTab('something-else', 'light');
    expect(page.theme()).toBe('dark');
    page.otherTab(null, null); // storage cleared
    expect([page.choice(), page.theme()]).toEqual(['system', 'light']);
  });

  test('still works where storage is blocked', () => {
    const page = start({ broken: true });
    page.choose('dark');
    expect([page.choice(), page.theme()]).toEqual(['dark', 'dark']);
  });
});
