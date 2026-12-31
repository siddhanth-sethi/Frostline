// Amounts as banks print them, turned into whole paise by string handling alone.
export interface Amount {
  paise: number;
  mark: 'cr' | 'dr' | null;
}

/** Empty or "-" is zero. Anything that is not clearly an amount is null. */
export function parseAmount(text: string): Amount | null {
  let s = text.replace(/₹|\bINR\b|\bRs\.?/gi, '').replace(/[,\s]/g, '');
  let mark: Amount['mark'] = null;
  const suffix = /\(?(cr|dr)\.?\)?$/i.exec(s);
  if (suffix) {
    mark = suffix[1].toLowerCase() as 'cr' | 'dr';
    s = s.slice(0, suffix.index);
    if (s === '') return null;
  }
  if (s === '' || s === '-') return { paise: 0, mark };
  const parts = /^([+-])?(\d*)(?:\.(\d{1,2}))?$/.exec(s);
  if (!parts) return null;
  const [, sign, rupees, paise = ''] = parts;
  // Thirteen digits of rupees still fits exactly; no real statement comes near it.
  if ((rupees === '' && paise === '') || rupees.length > 13) return null;
  const value = Number(rupees || '0') * 100 + Number(paise.padEnd(2, '0'));
  return { paise: sign === '-' && value !== 0 ? -value : value, mark };
}
