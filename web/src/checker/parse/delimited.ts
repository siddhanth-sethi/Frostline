// Text files and pasted rows, split into cells.

/** Banks export UTF-8 or UTF-16; a byte order mark, or many zero bytes, tells which. */
export function decode(bytes: Uint8Array): string {
  const zeros = bytes.subarray(0, 200).filter((b) => b === 0).length;
  let encoding = 'utf-8';
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (zeros > 20 && bytes[1] === 0)) encoding = 'utf-16le';
  else if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (zeros > 20 && bytes[0] === 0)) encoding = 'utf-16be';
  return new TextDecoder(encoding).decode(bytes); // the mark itself is dropped
}

const DELIMITERS = ['\t', ',', ';', '|'];

/** Whichever delimiter appears most, outside quotes, in the first ten lines. */
export function delimiterOf(text: string): string {
  const sample = text.split('\n').slice(0, 10).join('\n').replace(/"[^"]*"/g, '""');
  const count = (d: string, s: string) => s.split(d).length - 1;
  // Pasted tables are full of 1,23,000: those commas don't separate columns. A real CSV
  // quotes such numbers, so this only matters when another delimiter is there too.
  const otherThere = ['\t', ';', '|'].some((d) => count(d, sample) > 0);
  const commas = otherThere ? sample.replace(/\d,(?=(\d{2},)*\d{3}(?!\d))/g, '') : sample;
  let best = ',';
  let most = 0;
  for (const d of DELIMITERS) {
    const n = count(d, d === ',' ? commas : sample);
    if (n > most) [best, most] = [d, n];
  }
  return best;
}

/** Quoted fields may hold the delimiter, line breaks and doubled quotes. */
export function parseDelimited(text: string, delimiter = delimiterOf(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else if (c !== '\r') cell += c;
    } else if (c === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (c === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (c === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}
