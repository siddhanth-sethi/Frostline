// Dates as Indian banks print them: the day comes first.
export interface Day {
  year: number;
  month: number;
  day: number;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TIME = /[ T]+\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*([ap]\.?m\.?)?$/i;

function valid(year: number, month: number, day: number): Day | null {
  const real = new Date(Date.UTC(year, month - 1, day));
  const same = real.getUTCFullYear() === year && real.getUTCMonth() === month - 1 && real.getUTCDate() === day;
  return same && year >= 1970 && year <= 2200 ? { year, month, day } : null;
}

/** dd/mm/yyyy, dd-mm-yy, dd-MMM-yyyy or yyyy-mm-dd, with or without a time. */
export function parseDate(text: string): Day | null {
  const s = text.trim().replace(TIME, '');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/. ]+(\d{1,2}|[A-Za-z]{3,9})[-/., ]+(\d{2}|\d{4})$/.exec(s);
  if (!m) return null;
  const month = /^\d+$/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return valid(year, month, Number(m[1]));
}

export function formatDate({ year, month, day }: Day): string {
  const name = MONTHS[month - 1];
  return `${day} ${name[0].toUpperCase()}${name.slice(1)} ${year}`;
}

/** Midnight in India, in milliseconds since 1970. */
export function istMidnight({ year, month, day }: Day): number {
  return Date.UTC(year, month - 1, day) - 19_800_000;
}

export const compareDays = (a: Day, b: Day) => a.year - b.year || a.month - b.month || a.day - b.day;
