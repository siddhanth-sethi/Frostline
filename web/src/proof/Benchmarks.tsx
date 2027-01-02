// Numbers from `make bench`, and only from there.
import { useEffect, useState } from 'react';
import { Dash } from '../ui/Dash.tsx';
import { LedgerTable } from '../ui/LedgerTable.tsx';

interface Measured {
  date: string;
  commit: string;
  machine: { cpu: string; cores: number; memory: string; disk: string; os: string };
  results: { name: string; value: string; target?: string; met?: boolean }[];
}
/** `second` is the same measurement with 2 million accounts. */
export type BenchmarkFile = Measured & { second?: Measured };

function Results({ caption, data }: { caption: string; data: Measured }) {
  const { machine } = data;
  return (
    <>
      <p className="small quiet">
        Measured on {data.date} at commit {data.commit}: {machine.cpu}, {machine.cores} cores, {machine.memory},{' '}
        {machine.disk}, {machine.os}.
      </p>
      <LedgerTable
        caption={caption}
        columns={[{ head: 'Measure' }, { head: 'Result', numeric: true }, { head: 'Target', numeric: true }]}
        rows={data.results.map((r) => ({
          key: r.name,
          cells: [r.name, r.value, r.met === false ? `${r.target} (missed)` : r.target || <Dash key="t" meaning="No target" />],
        }))}
      />
    </>
  );
}

export function Benchmarks({ present = __HAS_BENCHMARKS__ }: { present?: boolean }) {
  const [data, setData] = useState<BenchmarkFile | null>(null);
  useEffect(() => {
    if (!present) return;
    let current = true;
    fetch(`${import.meta.env.BASE_URL}benchmarks.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => current && setData(json))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [present]);

  if (!data) return null;
  return (
    <section className="section stack benchmarks">
      <h2>Server benchmarks</h2>
      <p className="small quiet">These are for the server edition, not this page.</p>
      <Results caption="Server benchmarks" data={data} />
      {data.second && (
        <>
          <h3>A second workload: 2 million accounts</h3>
          <Results caption="Server benchmarks with 2 million accounts" data={data.second} />
        </>
      )}
    </section>
  );
}
