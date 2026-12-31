// Payments per second over the last minute, as one black line.
const W = 600;
const H = 120;

export function RateChart({ values, capacity = 120 }: { values: number[]; capacity?: number }) {
  const top = Math.max(1, ...values);
  const x = (i: number) => (W * (capacity - values.length + i)) / (capacity - 1);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${(H - (v / top) * (H - 8)).toFixed(1)}`).join(' ');
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Payments per second, last 60 seconds. Highest ${top.toLocaleString('en-IN')}.`}>
        <line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} stroke="var(--color-rule)" />
        <polyline points={points} fill="none" stroke="var(--color-ink)" strokeWidth="2" />
      </svg>
      <figcaption className="small quiet">
        Payments a second over the last 60 seconds. Top of the chart: {top.toLocaleString('en-IN')}.
      </figcaption>
    </figure>
  );
}
