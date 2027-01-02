// Light, dark or whatever the system says. public/theme.js does the work and remembers.
import { useEffect, useId, useState } from 'react';

const CHOICES = [
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['system', 'System'],
] as const;

const saved = () => window.frostlineTheme?.choice() ?? 'system';

export function ThemeChoice() {
  const [choice, setChoice] = useState(saved);
  const name = useId();
  useEffect(() => {
    const follow = () => setChoice(saved());
    follow();
    window.addEventListener('frostline-theme', follow);
    return () => window.removeEventListener('frostline-theme', follow);
  }, []);

  return (
    <fieldset className="theme">
      <legend>Theme</legend>
      {CHOICES.map(([value, label]) => (
        <label key={value}>
          <input
            type="radio"
            name={name}
            value={value}
            checked={choice === value}
            onChange={() => {
              setChoice(value);
              window.frostlineTheme?.choose(value);
            }}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
