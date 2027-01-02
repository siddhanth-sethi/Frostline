import { formatPaise } from '../lib/money.ts';

/** An amount of money. `stolen` is the only thing that turns text orange. */
export function Amount({ paise, stolen = false, className = '' }: { paise: number; stolen?: boolean; className?: string }) {
  return (
    <span className={`amount ${className}`.trim()} data-stolen={stolen && paise > 0 ? 'true' : undefined}>
      {formatPaise(paise)}
    </span>
  );
}
