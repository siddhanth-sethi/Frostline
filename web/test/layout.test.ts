import { describe, expect, test } from 'vitest';
import type { TraceResult, TracedAccount, TracedPayment } from '../src/engine/types.ts';
import { FULL, layoutTrail, NODE_H, NODE_W, sizeFor } from '../src/trail/layout.ts';

const account = (no: number, layer: number, stolen: number, balance = stolen): TracedAccount => ({
  no, layer, stolen, balance, received: stolen, byReport: [stolen],
});
const payment = (id: number, from: number, to: number, stolen: number): TracedPayment => ({
  id, from, to, amount: stolen, ts: id, stolen, byReport: [stolen],
});
function result(accounts: TracedAccount[], payments: TracedPayment[], reports = [1]): TraceResult {
  return {
    rule: 'victims_first', asOf: null, accounts, payments,
    reports: reports.map((paymentId) => ({ paymentId, followed: 0, held: 0, withdrawn: 0 })),
    totals: { followed: 0, held: 0, withdrawn: 0, balances: 0 }, events: 0, truncated: false,
  };
}

const asha = result(
  [account(900001, 1, 1910000), account(900002, 2, 1000000, 1500000), account(900003, 2, 0, 890000), account(900004, 3, 90000, 13000000)],
  [
    payment(1, 900000, 900001, 5000000),
    payment(2, 900001, 900002, 3000000),
    payment(3, 900001, 900003, 90000),
    payment(4, 900003, 900004, 90000),
    payment(5, 900002, 1, 2000000),
  ],
);

function overlaps(nodes: { x: number; y: number }[]) {
  return nodes.some((a, i) =>
    nodes.slice(i + 1).some((b) => Math.abs(a.x - b.x) < NODE_W && Math.abs(a.y - b.y) < NODE_H),
  );
}

describe('layoutTrail', () => {
  test('puts the victim first, then one column per layer, then cash at the bottom', () => {
    const { nodes, width } = layoutTrail(asha, 1100);
    const columns = nodes.map((n) => [n.id, n.column]);
    expect(columns).toEqual([
      ['a900000', 0], ['a900001', 1], ['a900002', 2], ['a900003', 2], ['a900004', 3], ['cash', 4],
    ]);
    expect(nodes[0]).toMatchObject({ kind: 'victim', reported: 5000000, x: 0 });
    const cash = nodes.at(-1)!;
    expect(cash).toMatchObject({ kind: 'cash', stolen: 2000000 });
    expect(cash.y + NODE_H).toBe(Math.max(...nodes.map((n) => n.y + NODE_H)));
    expect(cash.x).toBe(1100 - NODE_W);
    expect(width).toBe(1100);
  });

  test('gives the same positions for the same input, with no boxes on top of each other', () => {
    expect(layoutTrail(asha, 900)).toEqual(layoutTrail(asha, 900));
    expect(overlaps(layoutTrail(asha, 900).nodes)).toBe(false);
  });

  test('never squeezes columns closer than 200, and scrolls instead', () => {
    const { nodes, width } = layoutTrail(asha, 300);
    expect(nodes[1].x - nodes[0].x).toBe(200);
    expect(width).toBe(4 * 200 + NODE_W);
  });

  test('draws thicker lines for more stolen money', () => {
    const { edges } = layoutTrail(asha, 1100);
    const widths = Object.fromEntries(edges.map((e) => [e.id, e.width]));
    expect(widths['a900000-a900001']).toBe(12);
    expect(widths['a900001-a900002']).toBeCloseTo(1.5 + 10.5 * 0.6);
    expect(edges.every((e) => e.path.startsWith('M ') && e.path.includes(' C '))).toBe(true);
  });

  test('groups the ninth account in a column and everything after it', () => {
    const nine = Array.from({ length: 9 }, (_, i) => account(100 + i, 1, 1000 - i));
    const layout = layoutTrail(result(nine, nine.map((a, i) => payment(i + 1, 50, a.no, a.stolen)), [1]), 900);
    const column = layout.nodes.filter((n) => n.column === 1);
    expect(column).toHaveLength(8);
    expect(column.at(-1)).toMatchObject({ kind: 'group', count: 2, stolen: 993 + 992 });
    expect(column.map((n) => n.no).slice(0, 3)).toEqual([100, 101, 102]);
    expect(overlaps(layout.nodes)).toBe(false);
    // The two hidden payments share the line to the group.
    expect(layout.edges.find((e) => e.to === 'g1')!.stolen).toBe(993 + 992);
    const eight = nine.slice(0, 8);
    expect(layoutTrail(result(eight, []), 900).nodes.some((n) => n.kind === 'group')).toBe(false);
  });

  test('bends money going back below both boxes', () => {
    const back = result(
      [account(20, 1, 100), account(30, 2, 0)],
      [payment(1, 10, 20, 100), payment(2, 20, 30, 60), payment(3, 30, 20, 60)],
    );
    const layout = layoutTrail(back, 900);
    const line = layout.edges.find((e) => e.id === 'a30-a20')!;
    expect(layout.height).toBe(NODE_H + 80);
    expect(line.path).toContain(` ${NODE_H + 80},`);
  });

  test('leaves out lines that carried nothing and handles an empty trail', () => {
    const empty = layoutTrail(result([], []), 900);
    expect(empty).toEqual({ nodes: [], edges: [], width: NODE_W, height: NODE_H });
    const zero = result([account(20, 1, 0)], [payment(1, 10, 20, 0)]);
    expect(layoutTrail(zero, 900).edges).toEqual([]);
  });
});

test('tightens the boxes only when that is enough to fit', () => {
  // Five columns: victim, three layers and cash.
  expect(sizeFor(asha, 4 * 200 + NODE_W)).toEqual(FULL);
  const tight = sizeFor(asha, 960);
  expect(tight).toEqual({ node: 164, column: 196 });
  expect(layoutTrail(asha, 960, tight).width).toBeLessThanOrEqual(960);
  expect(sizeFor(asha, 808)).toEqual({ node: 148, column: 164 });
  // Where nothing fits it scrolls, so the boxes stay roomy.
  expect(sizeFor(asha, 300)).toEqual(FULL);
  // Even at the tightest size a line has room to show between two columns.
  const { nodes } = layoutTrail(asha, 808, sizeFor(asha, 808));
  expect(nodes[1].x - nodes[0].x - 148).toBeGreaterThanOrEqual(16);
});
