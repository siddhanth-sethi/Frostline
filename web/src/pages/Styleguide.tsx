// Development only: the tokens, type and components in one place.
const COLOURS = ['paper', 'ink', 'mark', 'mark-wash', 'rule', 'quiet'];

export default function Styleguide() {
  return (
    <main className="page stack">
      <h1>Styleguide</h1>
      <h2>Colours</h2>
      <ul className="row">
        {COLOURS.map((name) => (
          <li key={name} className="small">
            <div style={{ width: 80, height: 48, border: '1px solid', background: `var(--color-${name})` }} />
            {name}
          </li>
        ))}
      </ul>
      <h2>Type</h2>
      <p className="display">Display 56/60</p>
      <h1>Heading one</h1>
      <h2>Heading two</h2>
      <p>Body text at 17/27, set in IBM Plex Sans.</p>
      <p className="small">Small text at 14/20.</p>
      <p className="big-amount amount">₹1,73,000</p>
      <p className="amount">1111111</p>
      <p className="amount">8888888</p>
    </main>
  );
}
