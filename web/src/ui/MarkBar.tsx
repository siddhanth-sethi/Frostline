/**
 * How much of a balance is stolen. The grey track is the balance; the orange part is
 * the stolen share, at least 3px wide whenever it is not zero.
 */
export function MarkBar({ stolen, balance, label, grow = false }: { stolen: number; balance: number; label?: string; grow?: boolean }) {
  const share = stolen > 0 ? Math.min(1, balance > 0 ? stolen / balance : 1) : 0;
  return (
    <div className="markbar" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {share > 0 && (
        <div
          className={grow ? 'markbar-fill markbar-grow' : 'markbar-fill'}
          data-stolen="true"
          style={{ width: `${(share * 100).toFixed(2)}%` }}
        />
      )}
    </div>
  );
}
