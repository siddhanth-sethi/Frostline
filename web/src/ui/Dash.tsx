export function Dash({ meaning }: { meaning: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-note">{meaning}</span>
    </>
  );
}
