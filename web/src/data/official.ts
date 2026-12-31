// The two worked examples in the Home Ministry SOP (Annexure V), as published. Amounts in
// paise. `shares` is the official answer: what is left in the account for each victim.
export interface OfficialExample {
  name: 'official-1' | 'official-2';
  title: string;
  account: number;
  victims: string[];
  reports: number[];
  /** Positions in `victims`, in the order the complaints arrived. */
  complaintOrder: number[];
  disputed: number[];
  shares: number[];
}

export const SOURCE_URL =
  'https://cdnbbsr.s3waas.gov.in/s3ec03936824c0191953647ec609b4f49b/uploads/2026/06/2026061955.pdf';

export const OFFICIAL_EXAMPLES: OfficialExample[] = [
  {
    name: 'official-1',
    title: 'Example 1: three victims, one account',
    account: 920001,
    victims: ['A', 'B', 'C'],
    reports: [100000000002, 100000000004, 100000000006],
    complaintOrder: [1, 0, 2],
    disputed: [9_700_000, 5_800_000, 15_000_000],
    shares: [0, 800_000, 15_000_000],
  },
  {
    name: 'official-2',
    title: 'Example 2: five victims, one payment out',
    account: 930001,
    victims: ['V', 'W', 'X', 'Y', 'Z'],
    reports: [200000000001, 200000000002, 200000000003, 200000000004, 200000000005],
    complaintOrder: [2, 0, 3, 4, 1],
    disputed: [8_532_600, 3_844_300, 5_000_000, 5_000_000, 3_000_000],
    shares: [6_944_697, 3_128_882, 4_069_508, 4_069_508, 2_441_705],
  },
];
