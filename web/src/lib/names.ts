// Made-up names for made-up accounts. The same number always gets the same name.
const FIRST = [
  'Aarav', 'Aditi', 'Ananya', 'Arjun', 'Bhavna', 'Deepak', 'Divya', 'Farhan', 'Gauri', 'Harish', 'Ishaan', 'Jaya',
  'Karan', 'Kavita', 'Manish', 'Meera', 'Nikhil', 'Pooja', 'Rahul', 'Sana', 'Sunil', 'Tanvi', 'Vikram', 'Zoya',
];
const LAST = [
  'Bose', 'Das', 'Gupta', 'Iyer', 'Joshi', 'Khan', 'Kulkarni', 'Menon', 'Nair', 'Patel', 'Rao', 'Reddy', 'Shah',
  'Sharma', 'Singh', 'Verma',
];
const SHOPS = ['Kirana', 'Tea Stall', 'Medicals', 'Tailors', 'Mobile Shop', 'Sweets'];

export const CASH = 1;
export const EXTERNAL = 2;

/** The accounts of the hand-written stories. */
const STORY: Record<number, string> = {
  [CASH]: 'Withdrawn as cash',
  [EXTERNAL]: 'Outside',
  900000: 'Asha',
  900001: 'Mule 1',
  900002: 'Mule 2',
  900003: "Ravi's shop",
  900004: 'Wholesaler',
  910000: 'Victim',
  910034: 'Wholesaler A',
  910035: 'Wholesaler B',
  920001: 'Account 920001',
  920011: 'Victim A',
  920012: 'Victim B',
  920013: 'Victim C',
  930001: 'Account 930001',
  930011: 'Victim V',
  930012: 'Victim W',
  930013: 'Victim X',
  930014: 'Victim Y',
  930015: 'Victim Z',
};

// Spreads neighbouring numbers over the two name lists.
const scatter = (n: number) => Math.abs(Math.imul(n | 0, 2654435761) >>> 7);

export function isShop(no: number): boolean {
  if (no === 900003) return true;
  if (no >= 910026 && no <= 910033) return true;
  // Simulated accounts: by the last two digits, 85 to 96 are shops.
  return no >= 1_000_000 && no % 100 >= 85 && no % 100 <= 96;
}

export function nameOf(no: number): string {
  if (STORY[no]) return STORY[no];
  const h = scatter(no);
  const first = FIRST[h % FIRST.length];
  if (isShop(no)) return `${first}'s ${SHOPS[(h >>> 5) % SHOPS.length]}`;
  return `${first} ${LAST[(h >>> 5) % LAST.length]}`;
}
