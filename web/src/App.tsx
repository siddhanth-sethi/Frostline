import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Check } from './pages/Check.tsx';
import { Demo } from './pages/Demo.tsx';
import { Home } from './pages/Home.tsx';
import { Lab } from './pages/Lab.tsx';
import { Proof } from './pages/Proof.tsx';
import { Try } from './pages/Try.tsx';

const Styleguide = import.meta.env.DEV ? lazy(() => import('./pages/Styleguide.tsx')) : null;

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/demo" element={<Demo />} />
        <Route path="/try" element={<Try />} />
        <Route path="/proof" element={<Proof />} />
        <Route path="/check" element={<Check />} />
        <Route path="/lab" element={<Lab />} />
        {Styleguide && (
          <Route
            path="/styleguide"
            element={
              <Suspense>
                <Styleguide />
              </Suspense>
            }
          />
        )}
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
