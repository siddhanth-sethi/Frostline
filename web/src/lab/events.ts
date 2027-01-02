// What happened around a crash, worked out from the stream of stats.
import type { ServerStats } from '../engine/server.ts';

export interface Crash {
  /** When the button was pressed, the engine's count then, and which process was running. */
  at: number;
  payments: number;
  startedMs: number;
  seenDown: boolean;
}

const count = (n: number) => n.toLocaleString('en-IN');

/** Takes the next stats; returns what to add to the log and whether the crash is still being watched. */
export function follow(crash: Crash, stats: Pick<ServerStats, 'state' | 'payments' | 'recovery' | 'startedMs'>, now: number) {
  if (stats.state !== 'ready') {
    return { crash: { ...crash, seenDown: true }, lines: crash.seenDown ? [] : ['Recovering'] };
  }
  // Still the old process answering. A restart shows as a new start time, even when the
  // engine was back before anyone saw it gone.
  if (stats.startedMs === crash.startedMs) return { crash, lines: [] };
  const seconds = ((now - crash.at) / 1000).toFixed(1);
  // What it holds now: everything saved before must still be there, and whatever was replayed
  // from the log must have matched it.
  const match = stats.recovery?.verified && stats.payments >= crash.payments ? 'Hash matches.' : 'Hash does NOT match.';
  const lines = [`Back in ${seconds} s. ${count(stats.payments)} payments. ${match}`];
  return { crash: null, lines: crash.seenDown ? lines : ['Recovering', ...lines] };
}

export const killed = (payments: number) => `Killed at ${count(payments)} payments`;
/** The page hears the count twice a second, so traffic has moved on by the time of the press. */
export const STALE_COUNT = 'That count is up to half a second old, so the engine can come back with more.';
