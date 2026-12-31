// A fake engine: remembers what it was asked and answers, or fails, as told.
import { vi } from 'vitest';
import type { Engine, Stats } from '../src/engine.ts';

export const STATS: Stats = {
  state: 'ready',
  payments: 9,
  accounts: 5,
  lsn: 9,
  stateHash: '00000000000000ab',
  perSecond: 3,
  commitP99Ms: 1.5,
  lastTraceMicros: 12,
  recovery: { payments: 9, millis: 2, tornBytes: 0, verified: true },
  shards: [],
  startedMs: 1,
};

export const TRACE =
  '{"rule":"victims_first","asOf":null,"reports":[{"paymentId":1,"followed":5,"held":5,"withdrawn":0}],' +
  '"accounts":[{"no":2,"layer":1,"balance":5,"received":5,"stolen":5,"byReport":[5]}],' +
  '"payments":[{"id":1,"from":3,"to":2,"amount":5,"ts":1,"stolen":5,"byReport":[5]}],' +
  '"totals":{"followed":5,"held":5,"withdrawn":0,"balances":5},"events":1,"truncated":false}';

export function fakeEngine(): Engine {
  return {
    addPayments: vi.fn(async (p) => ({ added: p.length, duplicates: 0, rejected: [] })),
    trace: vi.fn(async () => ({ json: TRACE, micros: 7 })),
    account: vi.fn(async (no) => ({ no, balance: 1, in: 2, out: 1 })),
    stats: vi.fn(async () => STATS),
    simStart: vi.fn(async () => {}),
    simStop: vi.fn(async () => {}),
    scenario: vi.fn(async () => ({ added: 9, duplicates: 0, rejected: [] })),
    crash: vi.fn(async () => {}),
    close: vi.fn(),
  };
}
