import type { ButtonHTMLAttributes } from 'react';

export function Button({ variant = 'primary', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' }) {
  return <button type="button" className={`btn btn-${variant} ${className}`.trim()} {...rest} />;
}
