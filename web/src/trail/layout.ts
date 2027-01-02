// Where each account sits and how each line runs. Pure: the same input gives the same picture.
import { CASH } from '../lib/names.ts';
import type { TraceResult } from '../engine/types.ts';

export const NODE_W = 176;
export const NODE_H = 68;
const GAP = 20;
const MIN_COLUMN = 200;
const MAX_PER_COLUMN = 8;
const BEND = 80;

export interface TrailNode {
  id: string;
  kind: 'victim' | 'account' | 'group' | 'cash';
  column: number;
  x: number;
  y: number;
  /** The account number, for a victim or an account. */
  no?: number;
  stolen: number;
  balance: number;
  /** For a victim, what they paid. For cash, what was taken out, stolen or not. */
  reported: number;
  /** How many accounts a group stands for. */
  count: number;
}

export interface TrailEdge {
  id: string;
  from: string;
  to: string;
  stolen: number;
  width: number;
  path: string;
}

export interface TrailLayout {
  nodes: TrailNode[];
  edges: TrailEdge[];
  width: number;
  height: number;
}

/** How wide a box is, and how close two columns may come. */
export interface Size {
  node: number;
  column: number;
}
export const FULL: Size = { node: NODE_W, column: MIN_COLUMN };
/** Tighter boxes, for a trail that only just does not fit. */
const COMPACT: Size[] = [
  { node: 164, column: 196 },
  { node: 148, column: 164 },
];

/** The roomiest size at which this trail fits `width`, or the full one if none does. */
export function sizeFor(result: TraceResult, width: number): Size {
  return [FULL, ...COMPACT].find((size) => layoutTrail(result, width, size).width <= width) ?? FULL;
}

type Draft = Omit<TrailNode, 'x' | 'y'>;

const bySize = (a: Draft, b: Draft) => b.stolen - a.stolen || (a.no ?? 0) - (b.no ?? 0);

const node = (part: Partial<Draft> & Pick<Draft, 'id' | 'kind' | 'column'>): Draft => ({
  stolen: 0,
  balance: 0,
  reported: 0,
  count: 1,
  ...part,
});

/** `width` is the room available; wider pictures scroll. */
export function layoutTrail(result: TraceResult, width: number, size: Size = FULL): TrailLayout {
  const reported = new Set(result.reports.map((r) => r.paymentId));
  const listed = new Set(result.accounts.map((a) => a.no));
  const idOf = new Map<number, string>();

  // Column 0 is whoever paid the reported payments and received none of the trail back.
  const victims = new Map<number, number>();
  for (const p of result.payments) {
    if (reported.has(p.id) && !listed.has(p.from)) victims.set(p.from, (victims.get(p.from) ?? 0) + p.amount);
  }
  const columns: Draft[][] = [[]];
  for (const [no, amount] of victims) {
    idOf.set(no, `a${no}`);
    columns[0].push(node({ id: `a${no}`, kind: 'victim', column: 0, no, reported: amount }));
  }
  for (const a of result.accounts) {
    while (columns.length <= a.layer) columns.push([]);
    idOf.set(a.no, `a${a.no}`);
    columns[a.layer].push(
      node({ id: `a${a.no}`, kind: 'account', column: a.layer, no: a.no, stolen: a.stolen, balance: a.balance }),
    );
  }

  // More than eight in a column: show seven, and one box for the rest.
  columns.forEach((column, c) => {
    column.sort(bySize);
    if (column.length <= MAX_PER_COLUMN) return;
    const rest = column.splice(MAX_PER_COLUMN - 1);
    const group = node({ id: `g${c}`, kind: 'group', column: c, count: rest.length });
    for (const r of rest) {
      group.stolen += r.stolen;
      group.balance += r.balance;
      group.reported += r.reported;
      idOf.set(r.no!, group.id);
    }
    column.push(group);
  });

  const cashPayments = result.payments.filter((p) => p.to === CASH);
  const cash = cashPayments.reduce((sum, p) => sum + p.stolen, 0);
  const count = columns.length + (cash > 0 ? 1 : 0);
  const step = Math.max(size.column, (width - size.node) / Math.max(1, count - 1));
  const tall = (n: number) => (n ? n * NODE_H + (n - 1) * GAP : 0);
  let height = Math.max(NODE_H, ...columns.map((c) => tall(c.length)));

  const nodes: TrailNode[] = [];
  columns.forEach((column, c) => {
    const top = (height - tall(column.length)) / 2;
    column.forEach((d, i) => nodes.push({ ...d, x: c * step, y: top + i * (NODE_H + GAP) }));
  });
  if (cash > 0) {
    idOf.set(CASH, 'cash');
    nodes.push({
      ...node({
        id: 'cash',
        kind: 'cash',
        column: columns.length,
        stolen: cash,
        reported: cashPayments.reduce((sum, p) => sum + p.amount, 0),
      }),
      x: columns.length * step,
      y: height - NODE_H,
    });
  }

  // One line between two boxes, however many payments it stands for.
  const lines = new Map<string, { from: string; to: string; stolen: number }>();
  for (const p of result.payments) {
    const from = idOf.get(p.from);
    const to = idOf.get(p.to);
    if (!from || !to || from === to || p.stolen <= 0) continue;
    const key = `${from}-${to}`;
    const line = lines.get(key) ?? { from, to, stolen: 0 };
    line.stolen += p.stolen;
    lines.set(key, line);
  }

  const at = new Map(nodes.map((n) => [n.id, n]));
  const largest = Math.max(1, ...[...lines.values()].map((l) => l.stolen));
  const edges: TrailEdge[] = [...lines].map(([id, line]) => {
    const a = at.get(line.from)!;
    const b = at.get(line.to)!;
    const x1 = a.x + size.node;
    const y1 = a.y + NODE_H / 2;
    const x2 = b.x;
    const y2 = b.y + NODE_H / 2;
    // Half the gap each way. Going back there is no gap, so the curve is given one to swing out.
    const d = x2 > x1 ? (x2 - x1) / 2 : 40;
    let path = `M ${x1} ${y1} C ${x1 + d} ${y1}, ${x2 - d} ${y2}, ${x2} ${y2}`;
    if (x2 <= x1) {
      // Money going back: bend below both boxes.
      const low = Math.max(a.y, b.y) + NODE_H + BEND;
      path = `M ${x1} ${y1} C ${x1 + d} ${low}, ${x2 - d} ${low}, ${x2} ${y2}`;
      height = Math.max(height, low);
    }
    return { id, from: line.from, to: line.to, stolen: line.stolen, width: 1.5 + (10.5 * line.stolen) / largest, path };
  });

  return { nodes, edges, width: (count - 1) * step + size.node, height };
}
