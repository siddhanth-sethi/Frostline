// The eight steps: what each says on screen, what to say out loud, and what it asks the
// engine. Every amount in a caption comes from the engine's answer.
import type { RuleName, TraceResult } from '../engine/types.ts';
import { CASH } from '../lib/names.ts';
import { formatPaise } from '../lib/money.ts';

export const DEMO_ACCOUNTS = 20_000;
export const DEMO_RATE = 9_500;
export const LAST_STEP = 8;
export const MAX_MINUTES = 20;

export const ASHA_REPORTS = [700000000001];
export const RING_REPORTS = [710000000001, 710000000002, 710000000003];
/** When Asha paid: 2026-12-01 09:05 India time. */
export const ASHA_PAID_AT = 1796096100000;

const minute = 60_000;

/** The last moment each early step shows: the first payment, then the spending, then cash. */
const SHOWN_UP_TO: Record<number, number> = {
  2: ASHA_PAID_AT,
  3: ASHA_PAID_AT + 9 * minute,
  4: ASHA_PAID_AT + 14 * minute,
};

export interface Question {
  story: 'asha' | 'ring';
  rule: RuleName;
  reports: number[];
  asOf?: number;
}

/** What to ask the engine for a step. Step 1 has no trail yet. */
export function questionFor(step: number, rule: RuleName, minutes: number): Question | null {
  if (step <= 1) return null;
  if (step >= LAST_STEP) return { story: 'ring', rule, reports: RING_REPORTS };
  // Before the report the bank sees only the payments, which no rule changes.
  if (step < 5) return { story: 'asha', rule: 'victims_first', reports: ASHA_REPORTS, asOf: SHOWN_UP_TO[step] };
  return { story: 'asha', rule, reports: ASHA_REPORTS, asOf: ASHA_PAID_AT + minutes * minute };
}

export interface Facts {
  /** Asha's whole story under the default rule. */
  story: TraceResult;
  /** The answer for this step, once it has arrived. */
  current: (TraceResult & { micros: number }) | null;
}

export interface Step {
  title: string;
  note: string;
  caption: (facts: Facts) => string;
}

function paid(r: TraceResult, from: number, to: number): string {
  const total = r.payments.filter((p) => p.from === from && p.to === to).reduce((n, p) => n + p.amount, 0);
  return formatPaise(total);
}

/** Minutes from the scam until the first rupee of it left as cash. */
export function minutesUntilCash(story: TraceResult): number {
  const scam = story.payments.find((p) => p.id === story.reports[0].paymentId)!;
  const cash = story.payments.find((p) => p.to === CASH)!;
  return Math.floor((cash.ts - scam.ts) / minute);
}

const micros = (f: Facts) => (f.current ? f.current.micros.toLocaleString('en-IN') : '…');

export const STEPS: Step[] = [
  {
    title: 'Payments are flowing',
    note: 'These are simulated payments, about as many a second as UPI averages.',
    caption: () => `${DEMO_ACCOUNTS.toLocaleString('en-IN')} made-up accounts are paying each other.`,
  },
  {
    title: 'A scam',
    note: 'One phone call, one payment. Nothing about it looks unusual to the bank.',
    caption: ({ story }) => `A caller tricks Asha into sending ${paid(story, 900000, 900001)} to Mule 1.`,
  },
  {
    title: 'The money moves',
    note: 'Point at Ravi: a shopkeeper who sold something and now holds stolen money, or has passed it on.',
    caption: ({ story }) =>
      `${paid(story, 900001, 900002)} goes to Mule 2. ${paid(story, 900001, 900003)} is spent at Ravi's shop. ` +
      `Ravi pays his wholesaler ${paid(story, 900003, 900004)}. He has no idea.`,
  },
  {
    title: 'Cash out',
    note: 'Cash cannot be followed. Every minute before this one mattered.',
    caption: ({ story }) => `Mule 2 withdraws ${paid(story, 900002, CASH)}.`,
  },
  {
    title: 'Asha reports it',
    note: 'Now the engine follows the reported payment forward, layer by layer.',
    caption: (f) => `The trail took ${micros(f)} microseconds to find.`,
  },
  {
    title: 'What to hold',
    note: 'This is the point of the whole project: hold the stolen part, not whole accounts.',
    caption: ({ current }) =>
      current
        ? `Freezing every account would lock ${formatPaise(current.totals.balances)}. Holding only the stolen money ` +
          `locks ${formatPaise(current.totals.held)}, and Ravi's shop keeps running.`
        : '…',
  },
  {
    title: "What if she'd reported sooner?",
    note: 'Drag the slider: the same ledger, asked as of an earlier time.',
    caption: ({ story }) =>
      `Within ${minutesUntilCash(story)} minutes, all ${formatPaise(story.reports[0].followed)} could still be held.`,
  },
  {
    title: 'A bigger ring',
    note: 'Three victims, four layers of mules. Switch the rule to show how much it matters.',
    caption: (f) =>
      f.current
        ? `${f.current.accounts.length} accounts, ${f.current.reports.length} reported payments, traced in ${micros(f)} microseconds.`
        : '…',
  },
];
