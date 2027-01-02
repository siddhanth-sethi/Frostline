import { useEffect, useMemo, useRef, useState } from 'react';
import type { TraceResult } from '../engine/types.ts';
import { MarkBar } from '../ui/MarkBar.tsx';
import { layoutTrail, NODE_H, sizeFor, type TrailNode } from './layout.ts';
import { Detail, spoken, titleOf, type NameOf } from './words.tsx';

/** How long each layer takes to draw. */
export const LAYER_MS = 350;

export interface TrailProps {
  result: TraceResult;
  /** False before the report: nothing is marked. */
  marked: boolean;
  /** Draw one layer at a time. */
  animate?: boolean;
  /** What each account is called, where the made-up names will not do. */
  name?: NameOf;
}

/** How much larger than usual the text is set: 1 normally, 2 at 200%. */
const textScale = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

/** The room there is, measured in the trail's own units, which grow with the text. */
function useRoom<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [room, setRoom] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // The picture's height is in rem, so a change of text size is also a change of size here.
    const watch = new ResizeObserver(([entry]) => setRoom((entry.contentRect.width || fallback) / textScale()));
    watch.observe(el);
    return () => watch.disconnect();
  }, [fallback]);
  return { ref, room };
}

const rem = (units: number) => `${units / 16}rem`;
/** Room for a focus outline and its offset. */
const EDGE = 6;

export function Trail({ result, marked, animate = false, name }: TrailProps) {
  const { ref, room } = useRoom<HTMLDivElement>(800);
  // Less the margin on both sides, so a trail that fits is not clipped.
  const size = useMemo(() => sizeFor(result, room - 2 * EDGE), [result, room]);
  const layout = useMemo(() => layoutTrail(result, room - 2 * EDGE, size), [result, room, size]);
  const [active, setActive] = useState<string | null>(null);
  const column = new Map(layout.nodes.map((n) => [n.id, n.column]));
  const after = (layers: number) => (animate ? { animationDelay: `${Math.max(0, layers) * LAYER_MS}ms` } : undefined);

  const box = (n: TrailNode) => (
    <div
      key={n.id}
      className={animate ? 'trail-node draw-in' : 'trail-node'}
      style={{ left: rem(n.x), top: rem(n.y), width: rem(size.node), height: rem(NODE_H), ...after(n.column - 1) }}
      tabIndex={0}
      role="group"
      aria-label={spoken(n, marked, name)}
      data-node={n.id}
      onMouseEnter={() => setActive(n.id)}
      onMouseLeave={() => setActive(null)}
      onFocus={() => setActive(n.id)}
      onBlur={() => setActive(null)}
    >
      <strong>{titleOf(n, name)}</strong>
      <Detail node={n} marked={marked} />
      {(n.kind === 'account' || n.kind === 'group') && (
        <div style={after(n.column)} className={animate && marked ? 'markbar-grow' : undefined}>
          <MarkBar stolen={marked ? n.stolen : 0} balance={n.balance} />
        </div>
      )}
    </div>
  );

  return (
    <div className="trail-scroll" ref={ref}>
      {/* A little room around the edge for focus outlines. */}
      <div className="trail" style={{ width: rem(layout.width), height: rem(Math.max(NODE_H, layout.height)), margin: EDGE }}>
        <svg width={rem(layout.width)} height={rem(layout.height)} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
          {layout.edges.map((e) => (
            <path
              key={`${e.id}${animate ? '-draw' : ''}`}
              d={e.path}
              pathLength={1}
              className={animate ? 'trail-line draw-in' : 'trail-line'}
              style={after(column.get(e.to)! - 1)}
              strokeWidth={marked ? e.width : 2}
              data-edge={e.id}
              data-stolen={marked ? 'true' : undefined}
              data-dim={active !== null && e.from !== active && e.to !== active ? 'true' : undefined}
            />
          ))}
        </svg>
        {layout.nodes.map(box)}
      </div>
    </div>
  );
}

/** On a narrow screen: the same trail as a list, indented by layer. */
export function TrailList({ result, marked, name }: TrailProps) {
  const { nodes } = useMemo(() => layoutTrail(result, 0), [result]);
  return (
    <ol aria-label="Trail, by layer" className="trail-list">
      {nodes.map((n) => (
        <li
          key={n.id}
          data-node={n.id}
          data-stolen={marked && n.stolen > 0 ? 'true' : undefined}
          style={{ marginLeft: Math.min(n.column, 4) * 16 }}
        >
          <strong>{titleOf(n, name)}</strong>{' '}
          <span className="small quiet">{n.kind === 'account' || n.kind === 'group' ? `layer ${n.column}` : ''}</span>
          <div className="small">
            <Detail node={n} marked={marked} />
          </div>
          {(n.kind === 'account' || n.kind === 'group') && (
            <MarkBar stolen={marked ? n.stolen : 0} balance={n.balance} />
          )}
        </li>
      ))}
    </ol>
  );
}
