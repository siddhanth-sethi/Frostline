import { SiteHeader } from '../ui/SiteHeader.tsx';
import { Notice } from '../ui/Notice.tsx';

export function Check() {
  return (
    <>
      <SiteHeader />
      <main className="page stack">
        <h1>Check a frozen account</h1>
        <Notice>The checker is not ready yet.</Notice>
      </main>
    </>
  );
}
