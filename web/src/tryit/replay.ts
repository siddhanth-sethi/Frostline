// A second, much simpler tracer, to check the engine against. It is written from the rules
// alone and does the obvious thing: it replays every payment in order, one by one, keeping
// for every account its balance and whose stolen money is in it. Nothing is indexed and
// nothing is clever, so it is slow on a large ledger and easy to read.
//
// Amounts are whole paise. Splitting uses BigInt, so no step rounds.
import type { RuleName } from '../engine/types.ts';

export const CASH = 1;
export const EXTERNAL = 2;
/** Money that reaches one of these has left the ledger, and a trail stops there. */
const isSink = (account: number) => account === CASH || account === EXTERNAL;

export interface Pay {
  id: number;
  from: number;
  to: number;
  amount: number;
  /** Milliseconds. Payments happen in order of time, then id. */
  ts: number;
}

export interface Replayed {
  /** What each account holds at the end. */
  balances: Map<number, number>;
  /** Stolen money left in each account, one figure for each report. */
  stolen: Map<number, number[]>;
  /** All the stolen money that ever came into each account. */
  received: Map<number, number>;
  /** For each report: what was followed from it, and how much of that left as cash or outside. */
  followed: number[];
  withdrawn: number[];
  /** The stolen money each payment carried. */
  carried: Map<number, number>;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/**
 * Shares `take` out in proportion to `parts`, so that the shares add up to `take` exactly.
 * Each gets its whole share rounded down. The paise left over go one each to the largest
 * remainders, and among equal remainders to the earlier part.
 */
export function split(parts: number[], take: number): number[] {
  const total = parts.reduce((a, b) => a + BigInt(b), 0n);
  if (take <= 0 || total === 0n) return parts.map(() => 0);
  const shares = parts.map((part, index) => {
    const exact = BigInt(part) * BigInt(take);
    return { index, whole: Number(exact / total), rest: exact % total };
  });
  let spare = take - sum(shares.map((s) => s.whole));
  for (const share of [...shares].sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1))) {
    if (spare === 0) break;
    share.whole += 1;
    spare -= 1;
  }
  return shares.map((s) => s.whole);
}

/** A stretch of money in an account, and the report it belongs to, or nobody's (-1). */
interface Lot {
  amount: number;
  owner: number;
}

interface State {
  balance: number;
  /** For the two rules that mix money: how much of each victim's is here. */
  taint: number[];
  /** For oldest money first: everything here, in the order it arrived. */
  queue: Lot[];
}

export function replay(payments: Pay[], reports: number[], rule: RuleName, asOf = Infinity): Replayed {
  const victims = reports.length;
  const none = () => new Array<number>(victims).fill(0);
  const states = new Map<number, State>();
  const state = (account: number) => {
    let s = states.get(account);
    if (!s) states.set(account, (s = { balance: 0, taint: none(), queue: [] }));
    return s;
  };
  const out: Replayed = {
    balances: new Map(),
    stolen: new Map(),
    received: new Map(),
    followed: none(),
    withdrawn: none(),
    carried: new Map(),
  };

  /** Moves the money out of the sender; returns the lots that left, oldest first. */
  function leaveInOrder(sender: State, amount: number): Lot[] {
    const lots: Lot[] = [];
    let wanted = amount;
    while (wanted > 0 && sender.queue.length > 0) {
      const front = sender.queue[0];
      const taken = Math.min(front.amount, wanted);
      lots.push({ amount: taken, owner: front.owner });
      front.amount -= taken;
      wanted -= taken;
      if (front.amount === 0) sender.queue.shift();
    }
    if (wanted > 0) lots.push({ amount: wanted, owner: -1 });
    return lots;
  }

  /** What this payment takes of each victim's money from a mixed account. */
  function leaveMixed(sender: State, amount: number): number[] {
    const stolen = sum(sender.taint);
    if (rule === 'victims_first') return split(sender.taint, Math.min(stolen, amount));
    // The same mix: the holder's own money is one more part of it.
    const own = Math.max(0, sender.balance - stolen);
    const shares = split([...sender.taint, own], Math.min(amount, stolen + own));
    shares.pop();
    const left = sender.balance - amount;
    // Under a rupee is not passed on, unless the account would then hold more than it has.
    return sum(shares) < 100 && stolen <= left ? none() : shares;
  }

  const inOrder = payments.filter((p) => p.ts <= asOf).sort((a, b) => a.ts - b.ts || a.id - b.id);
  for (const p of inOrder) {
    const report = reports.indexOf(p.id);
    const sender = isSink(p.from) ? null : state(p.from);
    const moved = none();
    let lots: Lot[] = [{ amount: p.amount, owner: -1 }];

    if (sender) {
      if (rule === 'oldest_first') {
        lots = leaveInOrder(sender, p.amount);
      } else {
        leaveMixed(sender, p.amount).forEach((share, v) => {
          moved[v] = share;
          sender.taint[v] -= share;
        });
      }
      sender.balance -= p.amount;
    }

    // A reported payment: whatever in it is not already an earlier victim's is this victim's.
    if (rule === 'oldest_first') {
      for (const lot of lots) {
        if (report >= 0 && lot.owner < 0) {
          lot.owner = report;
          out.followed[report] += lot.amount;
        }
        if (lot.owner >= 0) moved[lot.owner] += lot.amount;
      }
    } else if (report >= 0) {
      const rest = p.amount - sum(moved);
      moved[report] += rest;
      out.followed[report] = rest;
    }
    if (sum(moved) > 0) out.carried.set(p.id, sum(moved));

    if (isSink(p.to)) {
      moved.forEach((share, v) => (out.withdrawn[v] += share));
      continue;
    }
    const receiver = state(p.to);
    receiver.balance += p.amount;
    receiver.queue.push(...lots.map((lot) => ({ ...lot })));
    moved.forEach((share, v) => (receiver.taint[v] += share));
    if (sum(moved) > 0) out.received.set(p.to, (out.received.get(p.to) ?? 0) + sum(moved));
  }

  for (const [account, s] of states) {
    out.balances.set(account, s.balance);
    if (!out.received.has(account)) continue;
    const held = none();
    if (rule === 'oldest_first') {
      for (const lot of s.queue) if (lot.owner >= 0) held[lot.owner] += lot.amount;
    } else {
      s.taint.forEach((share, v) => (held[v] = share));
    }
    out.stolen.set(account, held);
  }
  return out;
}
