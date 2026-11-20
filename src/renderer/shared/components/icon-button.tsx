import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './shared.module.css';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  children: ReactNode;
}

export function IconButton({
  label,
  type = 'button',
  className,
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`${styles.iconButton} ${className ?? ''}`}
      {...rest}
    >
      {children}
    </button>
  );
}
