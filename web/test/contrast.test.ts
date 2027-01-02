// @vitest-environment node
// Every pair of text and background the stylesheet can produce, in both themes.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const styles = readFileSync('src/styles.css', 'utf8');

/** The tokens of one theme's block, as written. */
function theme(selector: string) {
  const from = tokens.indexOf(`${selector} {`);
  const block = tokens.slice(from, tokens.indexOf('}', from));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const PLAIN = ['canvas', 'surface', 'raised', 'subtle', 'hover', 'selected'];
/** [text, the backgrounds it is set on] */
const TEXT: [string, string[]][] = [
  ['ink', [...PLAIN, 'mark-wash']],
  ['muted', [...PLAIN, 'mark-wash']],
  ['quiet', [...PLAIN, 'mark-wash']],
  ['link', ['canvas', 'surface', 'raised', 'subtle']],
  ['mark', ['canvas', 'surface', 'raised', 'mark-wash']],
  ['on-action', ['action', 'action-hover', 'action-down']],
  ['good', ['good-bg']],
  ['warn', ['warn-bg']],
  ['bad', ['bad-bg', 'canvas', 'surface']],
  // Selected text is reversed.
  ['canvas', ['ink']],
];
/** Edges, focus rings, bars and chart lines need 3:1 rather than 4.5:1. */
const SHAPES: [string, string[]][] = [
  ['edge', ['canvas', 'surface', 'raised', 'subtle']],
  ['ink', PLAIN], // the focus ring
  ['mark', ['line', 'canvas', 'surface']],
  ['series-b', ['canvas']],
];

describe.each([
  ['light', theme(":root,\n:root[data-theme='light']")],
  ['dark', theme(":root[data-theme='dark']")],
])('%s theme', (_, colour) => {
  const pairs = (list: [string, string[]][]) => list.flatMap(([front, backs]) => backs.map((back) => [front, back]));

  test.each(pairs(TEXT))('%s text on %s reaches 4.5:1', (front, back) => {
    expect(ratio(colour[front], colour[back])).toBeGreaterThanOrEqual(4.5);
  });
  test.each(pairs(SHAPES))('%s against %s reaches 3:1', (front, back) => {
    expect(ratio(colour[front], colour[back])).toBeGreaterThanOrEqual(3);
  });
});

test('the focus ring is ink, and the strong orange is never a text colour', () => {
  expect(tokens).toContain('--ring: var(--ink);');
  expect(styles).not.toMatch(/(^|[^-\w])color:\s*var\(--mark-strong\)/m);
});

test('orange tokens are used only where stolen money is', () => {
  // Every rule that names one has data-stolen in its selector.
  const rules = styles.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+\{[^{}]*\}/g)!;
  const marked = rules.filter((rule) => /var\(--mark(-strong|-wash)?\)/.test(rule));
  expect(marked.length).toBeGreaterThan(5);
  for (const rule of marked) expect(rule.slice(0, rule.indexOf('{'))).toContain("[data-stolen='true']");
});
