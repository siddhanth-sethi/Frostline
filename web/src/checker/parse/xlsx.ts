// Excel files, read as text so that no amount ever passes through floating point.
import { readSheet } from 'read-excel-file/universal-single-thread';

const two = (n: number) => String(n).padStart(2, '0');

/** Excel stores 8900.1 as 8900.1000000000004; drop that noise, keep anything real. */
export function tidyNumber(raw: string): string {
  const noise = /^(-?\d+)(?:\.(\d*?))?(0{6,}\d{0,3}|9{6,}\d{0,3})$/.exec(raw);
  if (!noise || !raw.includes('.')) return raw;
  const [, whole, decimals = '', tail] = noise;
  if (decimals.length > 2) return raw;
  if (tail.startsWith('0')) return decimals ? `${whole}.${decimals}` : whole;
  // Rounding up 8900.0999999999: add one to the last kept digit, using integers.
  const places = decimals.length;
  const up = String(BigInt(whole.replace('-', '') + decimals) + 1n).padStart(places + 1, '0');
  const sign = whole.startsWith('-') ? '-' : '';
  return places ? `${sign}${up.slice(0, -places)}.${up.slice(-places)}` : sign + up;
}

export async function tableFromXlsx(file: ArrayBuffer): Promise<string[][]> {
  const rows = await readSheet(new Blob([file]), { parseNumber: tidyNumber });
  return rows.map((row) =>
    row.map((cell) => {
      if (cell === null || cell === undefined) return '';
      if (cell instanceof Date) return `${cell.getUTCFullYear()}-${two(cell.getUTCMonth() + 1)}-${two(cell.getUTCDate())}`;
      return String(cell).trim();
    }),
  );
}
