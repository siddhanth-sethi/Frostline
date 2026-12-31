import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';

const PAGES = [
  ['/demo', 'Demo'],
  ['/proof', 'Proof'],
  ['/check', 'Check an account'],
  ['/lab', 'Lab'],
];

export function SiteHeader({ children, menu = true, wide = false }: { children?: ReactNode; menu?: boolean; wide?: boolean }) {
  return (
    <header className="page row no-print" style={{ justifyContent: 'space-between', paddingBottom: 12, borderBottom: '1px solid var(--color-rule)', ...(wide && { maxWidth: 1440 }) }}>
      <Link to="/" style={{ fontWeight: 600 }}>
        Frostline
      </Link>
      {children}
      {menu && (
        <nav aria-label="Pages" className="row small">
          {PAGES.map(([to, name]) => (
            <NavLink key={to} to={to} end>
              {name}
            </NavLink>
          ))}
        </nav>
      )}
    </header>
  );
}
