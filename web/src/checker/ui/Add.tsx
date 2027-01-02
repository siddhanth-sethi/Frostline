// Step 1: a file, pasted rows, or the sample. All of it stays in this tab.
import { useState } from 'react';
import { Button } from '../../ui/Button.tsx';
import { FileDrop, TextArea } from '../../ui/fields.tsx';
import type { Source } from '../serve.ts';
import sample from '../../../../fixtures/sample-statement.csv?raw';

export function Add({ onSource, busy }: { onSource: (s: Source) => void; busy: boolean }) {
  const [pasted, setPasted] = useState('');
  return (
    <div className="stack">
      <FileDrop
        id="statement-file"
        label="Statement file (CSV or Excel)"
        accept=".csv,.tsv,.txt,.xlsx,.xls,.pdf"
        onFile={(file) => void file.arrayBuffer().then((bytes) => onSource({ kind: 'file', name: file.name, bytes }))}
      />
      <TextArea
        label="Or paste the rows, with their headings"
        rows={5}
        value={pasted}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setPasted(e.target.value)}
      />
      <div className="row">
        <Button disabled={busy || !pasted.trim()} onClick={() => onSource({ kind: 'text', text: pasted })}>
          Read these rows
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => onSource({ kind: 'text', text: sample })}>
          Try it with a sample
        </Button>
      </div>
    </div>
  );
}
