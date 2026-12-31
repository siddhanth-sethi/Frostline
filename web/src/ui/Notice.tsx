import type { ReactNode } from 'react';

/** Errors and warnings: black text, an icon and a black left border. */
export function Notice({ children, role = 'status' }: { children: ReactNode; role?: 'status' | 'alert' }) {
  return (
    <div className="notice" role={role}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" style={{ flex: 'none', marginTop: 3 }}>
        <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 9v5M10 5.5v1.5" stroke="currentColor" strokeWidth="2" />
      </svg>
      <div>{children}</div>
    </div>
  );
}
