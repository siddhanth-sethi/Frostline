import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { ThemeChoice } from './ThemeChoice.tsx';

const PAGES = [
  ['/demo', 'Demo'],
  ['/try', 'Try it'],
  ['/proof', 'Proof'],
  ['/check', 'Check an account'],
  ['/lab', 'Lab'],
];

export function SiteHeader({ children, menu = true, wide = false }: { children?: ReactNode; menu?: boolean; wide?: boolean }) {
  return (
    <header className="site-header no-print">
      <div className={wide ? 'page page-wide header-row' : 'page header-row'}>
        <Link to="/" className="wordmark">
          Frostline
        </Link>
        {children}
        {menu && (
          <nav aria-label="Pages">
            {PAGES.map(([to, name]) => (
              <NavLink key={to} to={to} end>
                {name}
              </NavLink>
            ))}
          </nav>
        )}
        <ThemeChoice />
      </div>
    </header>
  );
}
