import { describe, expect, test } from 'vitest';
import { formatPaise, formatRupeesRounded } from '../src/lib/money.ts';

describe('formatPaise', () => {
  // TESTING T14.
  test.each([
    [0, '₹0'],
    [5, '₹0.05'],
    [90000, '₹900'],
    [874143, '₹8,741.43'],
    [17300000, '₹1,73,000'],
    [1000000000, '₹1,00,00,000'],
    [-50000, '-₹500'],
  ])('%i paise shows as %s', (paise, shown) => {
    expect(formatPaise(paise)).toBe(shown);
  });

  test('rounds to whole rupees when asked', () => {
    expect(formatRupeesRounded(42381)).toBe('₹424');
    expect(formatRupeesRounded(90000)).toBe('₹900');
    expect(formatRupeesRounded(0)).toBe('₹0');
  });
});
