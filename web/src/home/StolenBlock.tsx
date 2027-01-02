// All the money in the accounts the scam touched, as one block in three layers. The middle
// layer is the stolen part; layer heights are in proportion to the amounts, which come from
// the engine. A slider pulls the layers apart.
import { useEffect, useId, useState } from 'react';
import { ASHA_REPORTS } from '../demo/script.ts';
import { useBackend, type BackendFactory } from '../engine/useBackend.ts';
import { formatPaise } from '../lib/money.ts';
import { Amount } from '../ui/Amount.tsx';
import { Button } from '../ui/Button.tsx';

export const START = 42;

/** The drawing's own units, in a square 1000 across. */
const CENTRE = 500;
const HALF_WIDTH = 260;
const HALF_DEPTH = 130;
const HEIGHT = 380;
/** How far an outer layer travels for each step of the slider: up and right, or down and left. */
const STEP_X = 0.82;
const STEP_Y = 0.81;

export interface Totals {
  all: number;
  stolen: number;
}

/** The three layers from the top down, each with where its top face starts and how thick it is. */
export function layers({ all, stolen }: Totals) {
  const middle = all > 0 ? (HEIGHT * stolen) / all : 0;
  const outer = (HEIGHT - middle) / 2;
  const top = CENTRE - HEIGHT / 2;
  return [
    { name: 'top', stolen: false, y: top, thickness: outer },
    { name: 'middle', stolen: true, y: top + outer, thickness: middle },
    { name: 'bottom', stolen: false, y: top + outer + middle, thickness: outer },
  ];
}

function Slab({ y, thickness, stolen, shift }: { y: number; thickness: number; stolen: boolean; shift: number }) {
  const left = CENTRE - HALF_WIDTH;
  const right = CENTRE + HALF_WIDTH;
  const down = y + HALF_DEPTH;
  return (
    <g
      className="slab"
      data-stolen={stolen ? 'true' : undefined}
      style={{ transform: `translate(${shift * STEP_X}px, ${-shift * STEP_Y}px)` }}
    >
      <path className="face-left" d={`M${left} ${y} L${CENTRE} ${down} v${thickness} L${left} ${y + thickness} Z`} />
      <path className="face-right" d={`M${CENTRE} ${down} L${right} ${y} v${thickness} L${CENTRE} ${down + thickness} Z`} />
      <path className="face-top" d={`M${CENTRE} ${y - HALF_DEPTH} L${right} ${y} L${CENTRE} ${down} L${left} ${y} Z`} />
    </g>
  );
}

export function StolenBlock({ createBackend }: { createBackend?: BackendFactory }) {
  const { backend } = useBackend(createBackend);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [value, setValue] = useState(START);
  const id = useId();

  useEffect(() => {
    if (!backend) return;
    let current = true;
    void (async () => {
      try {
        await backend.runScenario('asha', 0);
        const result = await backend.trace({ rule: 'victims_first', reports: ASHA_REPORTS });
        if (current) setTotals({ all: result.totals.balances, stolen: result.totals.held });
      } catch {
        // Without the engine there are no amounts to draw. The rest of the page still reads.
      }
    })();
    return () => {
      current = false;
    };
  }, [backend]);

  const rest = totals ? totals.all - totals.stolen : 0;
  // Top and bottom are the untouched money and move apart; the stolen layer stays put.
  const shifts = [value, 0, -value];

  return (
    <div className="money-block">
      <svg
        className="block-art"
        viewBox="0 0 1000 1000"
        role="img"
        aria-label={
          totals
            ? `A block standing for ${formatPaise(totals.all)} in the accounts the scam touched. ` +
              `The middle layer, ${formatPaise(totals.stolen)}, is stolen. The layers above and below it, ` +
              `${formatPaise(rest)}, are not.`
            : 'A block standing for the money in the accounts the scam touched.'
        }
      >
        {totals && (
          <g className="assembly">
            <ellipse className="art-shadow" cx={CENTRE} cy={925} rx={270} ry={34} />
            {/* Drawn from the bottom up, so that each layer covers the one under it. */}
            {layers(totals)
              .map((layer, i) => <Slab key={layer.name} {...layer} shift={shifts[i]} />)
              .reverse()}
          </g>
        )}
      </svg>
      {/* Kept in the page while the engine loads, so that nothing jumps when it answers. */}
      <div style={{ visibility: totals ? undefined : 'hidden' }}>
        <ul className="block-legend small">
          <li data-stolen="true">
            <span className="name">
              <span className="swatch" aria-hidden="true" />
              Stolen, hold this
            </span>
            <Amount paise={totals?.stolen ?? 0} stolen className="metric" />
          </li>
          <li>
            <span className="name">
              <span className="swatch" aria-hidden="true" />
              Not stolen, leave it alone
            </span>
            <Amount paise={rest} className="metric" />
          </li>
        </ul>
        <div className="param">
          <label htmlFor={id}>Pull out the stolen money</label>
          <output htmlFor={id} aria-live="off">
            {value}
          </output>
          <input id={id} type="range" min={0} max={100} step={1} value={value} onChange={(e) => setValue(Number(e.target.value))} />
          <Button variant="secondary" onClick={() => setValue(START)}>
            Reset
          </Button>
        </div>
      </div>
    </div>
  );
}
