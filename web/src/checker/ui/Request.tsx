// Step 4: the request, ready to edit, copy or print.
import { useState } from 'react';
import { Button } from '../../ui/Button.tsx';
import { TextArea } from '../../ui/fields.tsx';

export function Request({ draft }: { draft: string }) {
  const [letter, setLetter] = useState({ draft, text: draft, copied: '' });
  // A new calculation or new details start the letter again. Done while rendering, not in an
  // effect, which could run after a quick click and wipe what it had just said.
  if (letter.draft !== draft) setLetter({ draft, text: draft, copied: '' });
  const { text, copied } = letter;
  const setText = (next: string) => setLetter((old) => ({ ...old, text: next }));
  const setCopied = (next: string) => setLetter((old) => ({ ...old, copied: next }));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('Copied.');
    } catch {
      setCopied('Copying did not work. Select the text and copy it yourself.');
    }
  };

  return (
    <div className="stack">
      <div className="no-print stack">
        <TextArea label="Your request. Edit it as you like." rows={22} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row">
          <Button onClick={() => void copy()}>Copy</Button>
          <Button variant="secondary" onClick={() => window.print()}>
            Print or save as PDF
          </Button>
          <span role="status">{copied}</span>
        </div>
        <p className="small">This is a calculation, not legal advice. The bank and the police decide.</p>
      </div>
      {/* A text box prints as a box. This prints as a letter. */}
      <pre className="print-only letter" data-testid="printed-letter">
        {text}
      </pre>
    </div>
  );
}
