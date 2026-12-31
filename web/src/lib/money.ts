// Money is whole paise. Shown the Indian way: ₹1,73,000 and ₹8,741.43.
const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Paise are shown only when they are not zero. */
export function formatPaise(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rest = abs % 100;
  const rupees = whole.format((abs - rest) / 100);
  return `${sign}₹${rupees}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

/** To the nearest rupee, for places that say "about". */
export function formatRupeesRounded(paise: number): string {
  return formatPaise(Math.round(paise / 100) * 100);
}
