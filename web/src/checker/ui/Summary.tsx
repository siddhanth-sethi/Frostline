// What still needs fixing, and what was entered, each with a link back to its field.
import type { ReactNode } from 'react';
import { Icon } from '../../ui/Notice.tsx';

/** Puts the cursor in a field, opening whatever hides it. The address bar is left alone. */
function goTo(id: string) {
  const found = document.getElementById(id);
  if (!found) return;
  found.closest('details')?.setAttribute('open', '');
  const field = found.matches('input, select, textarea') ? found : found.querySelector<HTMLElement>('input, select, textarea');
  field?.focus();
  field?.scrollIntoView?.({ block: 'center' });
}

function Jump({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a
      href={`#${to}`}
      onClick={(e) => {
        e.preventDefault();
        goTo(to);
      }}
    >
      {children}
    </a>
  );
}

export interface Problem {
  /** The id of the field to put right. */
  field: string;
  text: string;
}

export function ErrorSummary({ problems }: { problems: Problem[] }) {
  if (problems.length === 0) return null;
  return (
    <section className="section error-summary no-print" data-tone="bad" aria-labelledby="problems">
      <h2 id="problems">
        <Icon tone="bad" />
        Fix these first
      </h2>
      <ul>
        {problems.map((p) => (
          <li key={p.field}>
            <Jump to={p.field}>{p.text}</Jump>
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface Entered {
  name: string;
  value: string;
  field: string;
}

export function Entries({ entries }: { entries: Entered[] }) {
  return (
    <dl className="entries">
      {entries.map(({ name, value, field }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
          <dd className="no-print">
            <Jump to={field}>
              Edit <span className="sr-note">{name.toLowerCase()}</span>
            </Jump>
          </dd>
        </div>
      ))}
    </dl>
  );
}
