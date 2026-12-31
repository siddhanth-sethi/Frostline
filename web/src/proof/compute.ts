// Both official examples, worked out by the engine now.
import type { OfficialExample } from '../data/official.ts';
import type { BrowserBackend } from '../engine/browser.ts';
import { RULES, type RuleName } from '../engine/types.ts';

export interface Computed {
  example: OfficialExample;
  /** What is left in the account for each victim, under each rule. */
  left: Record<RuleName, number[]>;
  /** The first holds, in the order of `example.victims`. */
  holds: number[];
}

export async function computeExample(backend: BrowserBackend, example: OfficialExample): Promise<Computed> {
  await backend.reset();
  await backend.runScenario(example.name, 0);
  const left = {} as Record<RuleName, number[]>;
  for (const rule of RULES) {
    const result = await backend.trace({ rule, reports: example.reports });
    const account = result.accounts.find((a) => a.no === example.account);
    left[rule] = account?.byReport ?? example.reports.map(() => 0);
  }
  const { balance } = await backend.account(example.account);
  const inOrder = await backend.firstHolds(
    balance,
    example.complaintOrder.map((i) => example.disputed[i]),
  );
  const holds = example.victims.map((_, i) => inOrder[example.complaintOrder.indexOf(i)]);
  return { example, left, holds };
}
