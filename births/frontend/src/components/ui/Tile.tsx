import React from 'react';
import { clsx } from 'clsx';

/**
 * Dashboard category tile: icon, label and an optional count badge.
 * The count is also written as " (n)" for screen readers (and for the label's accessible name).
 */
export function Tile({ icon, label, count, primary = false, className, ...props }: {
  icon: React.ReactNode;
  label: string;
  count?: number | null;
  primary?: boolean;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={clsx(
        'relative flex flex-col items-start justify-between gap-3 min-h-[116px] p-4 rounded-tile text-left transition',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2 active:scale-[0.98]',
        primary
          ? 'bg-accent-600 text-white shadow-float hover:bg-accent-700'
          : 'bg-subtle text-heading hover:bg-accent-50',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={clsx(
          'inline-flex items-center justify-center w-11 h-11 rounded-2xl [&>svg]:w-5 [&>svg]:h-5',
          primary ? 'bg-white/20 text-white' : 'bg-white text-accent-700',
        )}
      >
        {icon}
      </span>
      <span className="text-body-sm font-bold leading-snug pr-6">
        {label}
        {count !== undefined && count !== null && <span className="sr-only"> ({count})</span>}
      </span>
      {count !== undefined && count !== null && (
        <span
          aria-hidden="true"
          className={clsx(
            'absolute top-3 right-3 min-w-[28px] h-7 px-2 rounded-pill text-label-md flex items-center justify-center',
            primary ? 'bg-white text-accent-700' : count > 0 ? 'bg-accent-600 text-white' : 'bg-white text-muted',
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}
