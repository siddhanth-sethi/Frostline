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

// The same number must give the same name in every release, or the demo would rename people.
describe('generated names', () => {
  test.each([
    [1000000, 'Karan Bose'],
    [1000007, 'Sunil Kulkarni'],
    [1000085, "Sunil's Tea Stall"],
    [1000096, "Aditi's Tailors"],
    [1000097, 'Bhavna Gupta'],
    [1000123, 'Bhavna Nair'],
    [3000011, 'Ananya Kulkarni'],
    [910001, 'Rahul Kulkarni'],
    [910026, "Farhan's Medicals"],
    [910033, "Meera's Sweets"],
    [930099, 'Divya Das'],
    [5, 'Nikhil Kulkarni'],
  ])('%i is %s', (no, name) => {
    expect(nameOf(no)).toBe(name);
  });

  test.each([
    [900003, true],
    [900002, false],
    [910025, false],
    [910026, true],
    [910033, true],
    [910034, false],
    [999985, false], // below the simulated accounts
    [1000000, false],
    [1000084, false],
    [1000085, true],
    [1000096, true],
    [1000097, false],
    [1000185, true],
  ])('isShop(%i) is %s', (no, shop) => {
    expect(isShop(no)).toBe(shop);
  });

  test('every story account has its own name', () => {
    const story = [2, 910000, 910034, 910035, 920001, 920011, 920012, 920013, 930001, 930011, 930012, 930013, 930014, 930015];
    expect(story.map(nameOf)).toEqual([
      'Outside', 'Victim', 'Wholesaler A', 'Wholesaler B', 'Account 920001', 'Victim A', 'Victim B', 'Victim C',
      'Account 930001', 'Victim V', 'Victim W', 'Victim X', 'Victim Y', 'Victim Z',
    ]);
  });
});
