import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { App } from '../src/App.tsx';

test('the page opens with the headline', () => {
  render(<App />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Every rupee has a trail. Frostline follows it.',
  );
});

test('Try it comes after Demo in the header', () => {
  render(<App />);
  const links = [...screen.getByRole('navigation', { name: 'Pages' }).querySelectorAll('a')].map((a) => a.textContent);
  expect(links).toEqual(['Demo', 'Try it', 'Proof', 'Check an account', 'Lab']);
});
