import React from 'react';
import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline' | 'info';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  fullWidth?: boolean;
  children: React.ReactNode;
}

/**
 * Bouton — pill-shaped (DESIGN.md).
 * Primary: accent-600 fill with white text (4.84:1). Secondary: outlined pill.
 * Danger stays red: the accent never stands for a refusal or a legal state.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  className,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center font-semibold rounded-pill transition duration-200 active:scale-[0.98]',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
        'disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100',

        size === 'sm' && 'min-h-[44px] px-4 text-body-sm',
        size === 'md' && 'min-h-[52px] px-6 text-body-md',
        size === 'lg' && 'min-h-[56px] px-8 text-body-lg',

        variant === 'primary' && 'bg-accent-600 text-white shadow-float hover:bg-accent-700 focus-visible:ring-accent-600',
        (variant === 'secondary' || variant === 'info') &&
          'bg-white border-[1.5px] border-line-strong text-heading hover:bg-subtle focus-visible:ring-accent-600',
        variant === 'ghost' && 'bg-transparent text-muted hover:bg-subtle hover:text-heading focus-visible:ring-accent-600',
        variant === 'danger' && 'bg-danger-fg text-white hover:bg-[#991B1B] focus-visible:ring-danger-fg',
        variant === 'danger-outline' &&
          'bg-white border-[1.5px] border-danger-fg text-danger-fg hover:bg-danger-bg focus-visible:ring-danger-fg',

        fullWidth && 'w-full',
        className
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="w-5 h-5 mr-2 animate-spin" />}
      {children}
    </button>
  );
}
