import { BrowserRouter, Route, Routes } from 'react-router';
import { Home } from './pages/Home.tsx';
import { Proof } from './pages/Proof.tsx';

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/proof" element={<Proof />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
