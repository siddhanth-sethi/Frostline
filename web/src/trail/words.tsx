// What a box in the trail says. The same words appear in the wide picture, the narrow list
// and, for screen readers, in each box's label.
import { nameOf } from '../lib/names.ts';
import { formatPaise } from '../lib/money.ts';
import { Amount } from '../ui/Amount.tsx';
import type { TrailNode } from './layout.ts';

export function titleOf(n: TrailNode): string {
  if (n.kind === 'group') return `${n.count} more accounts`;
  if (n.kind === 'cash') return 'Withdrawn as cash';
  return nameOf(n.no!);
}

/** `marked` is false before the fraud is reported: the bank cannot see anything yet. */
export function spoken(n: TrailNode, marked: boolean): string {
  const name = titleOf(n);
  if (n.kind === 'victim') return `${name}, ${marked ? 'reported' : 'paid'} ${formatPaise(n.reported)}`;
  if (n.kind === 'cash') return `${name}, ${formatPaise(marked ? n.stolen : n.reported)}${marked ? ' stolen' : ''}`;
  if (!marked) return `${name}, balance ${formatPaise(n.balance)}`;
  if (n.stolen === 0) return `${name}, nothing to hold`;
  return `${name}, hold ${formatPaise(n.stolen)} of ${formatPaise(n.balance)}`;
}

function Word({ children }: { children: string }) {
  return (
    <span className="stolen-word" data-stolen="true">
      {children}
    </span>
  );
}

export function Detail({ node: n, marked }: { node: TrailNode; marked: boolean }) {
  if (n.kind === 'victim') {
    return (
      <span>
        {marked ? 'Reported' : 'Paid'} <Amount paise={n.reported} stolen={marked} />
      </span>
    );
  }
  if (n.kind === 'cash') {
    return (
      <span>
        <Amount paise={marked ? n.stolen : n.reported} stolen={marked} />
        {marked && (
          <>
            {' '}
            <Word>stolen</Word>
          </>
        )}
      </span>
    );
  }
  if (!marked) {
    return (
      <span>
        Balance <Amount paise={n.balance} />
      </span>
    );
  }
  if (n.stolen === 0) return <span>Nothing to hold</span>;
  return (
    <span>
      <Word>Hold</Word> <Amount paise={n.stolen} stolen /> of <Amount paise={n.balance} />
    </span>
  );
}
