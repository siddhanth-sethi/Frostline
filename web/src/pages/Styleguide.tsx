// Development only: the tokens, type and components in one place.
import { Amount } from '../ui/Amount.tsx';
import { Button } from '../ui/Button.tsx';
import { FileDrop, Select, TextInput } from '../ui/fields.tsx';
import { LedgerTable } from '../ui/LedgerTable.tsx';
import { MarkBar } from '../ui/MarkBar.tsx';
import { Notice } from '../ui/Notice.tsx';
import { StepBar } from '../ui/StepBar.tsx';
const COLOURS = ['canvas', 'surface', 'ink', 'quiet', 'line', 'edge', 'mark', 'mark-strong', 'mark-wash', 'good', 'warn', 'bad'];

export default function Styleguide() {
  return (
    <main className="page stack">
      <h1>Styleguide</h1>
      <h2>Colours</h2>
      <ul className="row">
        {COLOURS.map((name) => (
          <li key={name} className="small">
            <div style={{ width: 80, height: 48, border: '1px solid', background: `var(--${name})` }} />
            {name}
          </li>
        ))}
      </ul>
      <h2>Type</h2>
      <p className="display">Display</p>
      <h1>Heading one</h1>
      <h2>Heading two</h2>
      <p>Body text at 16/24, set in Inter. Headings and large amounts use Space Grotesk.</p>
      <p className="small">Small text at 14/20.</p>
      <p><code>IBM Plex Mono for paths and hashes</code></p>
      <p className="metric amount">₹1,73,000</p>
      <p className="amount">1111111</p>
      <p className="amount">8888888</p>
      <h2>Components</h2>
      <div className="row">
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button disabled>Disabled</Button>
      </div>
      <div className="row">
        <Select label="Rule">
          <option>victims_first</option>
        </Select>
        <TextInput label="With an error" error="This is what an error looks like" />
        <FileDrop label="Statement" accept=".csv" onFile={() => {}} />
      </div>
      <Notice>A notice: icon, words and a line down the side.</Notice>
      <Notice tone="good">Done.</Notice>
      <Notice tone="warn">Check this.</Notice>
      <Notice tone="bad">This did not work.</Notice>
      <p>
        <Amount paise={1910000} stolen /> stolen of <Amount paise={1910000} />
      </p>
      <MarkBar stolen={900} balance={8900} label="₹9 of ₹89 is stolen" />
      <LedgerTable
        caption="Sample"
        columns={[{ head: 'Account' }, { head: 'Hold', numeric: true }]}
        rows={[
          { key: 1, stolen: true, cells: ['Mule 1', <Amount key="a" paise={1910000} stolen />] },
          { key: 2, cells: ['Wholesaler', 'Nothing to hold'] },
        ]}
      />
      <StepBar step={4} total={8} title="Cash out" caption="Mule 2 withdraws ₹20,000." onBack={() => {}} onNext={() => {}} />
    </main>
  );
}
