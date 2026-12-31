import { Link } from 'react-router';

export function Home() {
  return (
    <main className="p-6">
      <h1>One stolen payment shouldn't freeze a whole account.</h1>
      <p>
        <Link to="/proof">See the official examples recomputed</Link>
      </p>
    </main>
  );
}
