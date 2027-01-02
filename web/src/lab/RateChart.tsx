// Payments per second over the last minute, as one line. A gap means the engine did not answer.
const W = 600;
const H = 120;
const TICKS = [1, 0.75, 0.5, 0.25, 0];
const AGES = ['60 s ago', '45 s', '30 s', '15 s', 'now'];

const count = (n: number) => n.toLocaleString('en-IN');

/** The next round number that four equal steps reach: 9,898 becomes 10,000. */
export function roundTop(highest: number): number {
  const rough = Math.max(1, highest / 4);
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * unit).find((n) => n >= rough)!;
  return 4 * step;
}

export function RateChart({ values, capacity = 120 }: { values: (number | null)[]; capacity?: number }) {
  const highest = Math.max(0, ...values.map((v) => v ?? 0));
  const top = roundTop(highest);
  const x = (i: number) => (W * (capacity - values.length + i)) / (capacity - 1);
  const y = (v: number) => H - (v / top) * (H - 8);

  const runs: string[][] = [[]];
  values.forEach((v, i) => {
    if (v === null) runs.push([]);
    else runs[runs.length - 1].push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  });

  return (
    <figure className="chart stack">
      <div className="chart-plot">
        <div className="chart-y" aria-hidden="true">
          {TICKS.map((t) => (
            <span key={t} style={{ top: `${(y(t * top) / H) * 100}%` }}>
              {count(Math.round(t * top))}
            </span>
          ))}
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Payments per second, last 60 seconds. Highest ${count(highest)}.`}
        >
          {TICKS.map((t) => (
            <line key={t} x1="0" y1={y(t * top)} x2={W} y2={y(t * top)} />
          ))}
          {runs
            .filter((run) => run.length > 0)
            .map((run) => (
              <polyline key={run[0]} points={run.join(' ')} />
            ))}
        </svg>
      </div>
      <div className="chart-x" aria-hidden="true">
        {AGES.map((age) => (
          <span key={age}>{age}</span>
        ))}
      </div>
      <figcaption className="small quiet">
        Payments a second over the last 60 seconds. Top of the chart: {count(top)}.
      </figcaption>
      <details className="small">
        <summary>Show the values</summary>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Payment rate values">
          <table className="ledger">
            <thead>
              <tr>
                <th scope="col">Seconds ago</th>
                <th scope="col" className="num">
                  Payments a second
                </th>
              </tr>
            </thead>
            <tbody>
              {values
                .map((v, i) => ({ v, ago: ((values.length - 1 - i) * 60) / capacity }))
                .reverse()
                .map(({ v, ago }) => (
                  <tr key={ago}>
                    <th scope="row">{ago.toFixed(1)}</th>
                    <td className="num">{v === null ? 'No answer' : count(v)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
