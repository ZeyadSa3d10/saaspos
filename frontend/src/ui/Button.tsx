import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export function Spinner({ size = 'md', label }: { size?: 'sm' | 'md' | 'lg'; label?: string }) {
  return (
    <span
      role="status"
      aria-label={label ?? 'Loading'}
      className={cn('ui-spinner', size !== 'md' && `ui-spinner--${size}`)}
    />
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  endIcon?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  block,
  loading,
  icon,
  endIcon,
  children,
  className,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'ui-btn',
        `ui-btn--${variant}`,
        size !== 'md' && `ui-btn--${size}`,
        block && 'ui-btn--block',
        loading && 'ui-btn--loading',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
      {endIcon}
      {loading && (
        <span className="ui-btn__spinner" aria-hidden="true">
          <Spinner size="sm" />
        </span>
      )}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'ghost' | 'outline' | 'danger';
  children: ReactNode;
}

export function IconButton({
  label,
  size = 'md',
  variant = 'ghost',
  children,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'ui-iconbtn',
        size !== 'md' && `ui-iconbtn--${size}`,
        variant !== 'ghost' && `ui-iconbtn--${variant}`,
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
