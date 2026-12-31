// Presenter keys. None fires while the person is typing or choosing in a field.
import { useEffect, useRef } from 'react';
import { RULES, type RuleName } from '../engine/types.ts';

export interface Shortcuts {
  next(): void;
  back(): void;
  rule(rule: RuleName): void;
  restart(): void;
  presenter(): void;
  notes(): void;
}

export function handleKey(e: KeyboardEvent, on: Shortcuts): void {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest?.('input, select, textarea, [contenteditable="true"]')) return;
  // Space on a button or a link already presses it.
  if (e.key === ' ' && target?.closest?.('button, a')) return;

  const rule = RULES[['1', '2', '3'].indexOf(e.key)];
  if (e.key === 'ArrowRight' || e.key === ' ') on.next();
  else if (e.key === 'ArrowLeft') on.back();
  else if (rule) on.rule(rule);
  else if (e.key.toLowerCase() === 'r') on.restart();
  else if (e.key.toLowerCase() === 'p') on.presenter();
  else if (e.key.toLowerCase() === 'n') on.notes();
  else return;
  e.preventDefault();
}

export function useShortcuts(on: Shortcuts): void {
  const latest = useRef(on);
  latest.current = on;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => handleKey(e, latest.current);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
}
