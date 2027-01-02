import type { ReactNode } from 'react';

export type Tone = 'info' | 'good' | 'warn' | 'bad';

// A different shape for each tone, so that colour is never the only difference.
const ICONS: Record<Tone, string> = {
  info: 'M10 1.75a8.25 8.25 0 1 0 0 16.5a8.25 8.25 0 0 0 0-16.5M10 9v5M10 5.5v1.5',
  good: 'M10 1.75a8.25 8.25 0 1 0 0 16.5a8.25 8.25 0 0 0 0-16.5M6 10.25l2.75 2.75L14 7.5',
  warn: 'M10 2.5L18.5 17h-17zM10 8v4M10 13.5V15',
  bad: 'M6.5 1.75h7l4.75 4.75v7l-4.75 4.75h-7L1.75 13.5v-7zM7 7l6 6M13 7l-6 6',
};

export function Icon({ tone }: { tone: Tone }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path d={ICONS[tone]} fill="none" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}

/** A message: an icon, the words and a line down the side. */
export function Notice({ children, role = 'status', tone }: { children: ReactNode; role?: 'status' | 'alert'; tone?: Tone }) {
  const shown = tone ?? (role === 'alert' ? 'bad' : 'info');
  return (
    <div className="notice" role={role} data-tone={shown}>
      <Icon tone={shown} />
      <div>{children}</div>
    </div>
  );
}
