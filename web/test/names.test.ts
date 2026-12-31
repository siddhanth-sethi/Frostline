import { describe, expect, test } from 'vitest';
import { isShop, nameOf } from '../src/lib/names.ts';

describe('names', () => {
  test('story accounts are named by number', () => {
    expect([900000, 900001, 900002, 900003, 900004, 1].map(nameOf)).toEqual([
      'Asha', 'Mule 1', 'Mule 2', "Ravi's shop", 'Wholesaler', 'Withdrawn as cash',
    ]);
  });

  test('other accounts get a steady made-up name, and shops are shops', () => {
    expect(nameOf(1000007)).toBe(nameOf(1000007));
    expect(nameOf(1000007)).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    expect(isShop(1000085)).toBe(true);
    expect(isShop(910027)).toBe(true);
    expect(isShop(1000007)).toBe(false);
    expect(nameOf(1000085)).toMatch(/^[A-Z][a-z]+'s (Kirana|Tea Stall|Medicals|Tailors|Mobile Shop|Sweets)$/);
    const names = new Set(Array.from({ length: 400 }, (_, i) => nameOf(2_000_000 + i)));
    expect(names.size).toBeGreaterThan(100);
  });
});
