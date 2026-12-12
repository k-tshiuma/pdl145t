import React from 'react';
import { clsx } from 'clsx';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  required?: boolean;
  hint?: string;
  isIdField?: boolean; // Active JetBrains Mono pour NNI/codes
  icon?: React.ReactNode; // lucide icon shown inside the field, on the left
  trailing?: React.ReactNode; // control shown inside the field, on the right (e.g. show password)
}

/** Shared look of text fields, selects and text areas (DESIGN.md: 16px radius, 52px high). */
export const fieldClass = (error?: string) => clsx(
  'w-full min-h-[52px] px-4 py-3 rounded-field bg-white text-body-md text-heading',
  'border-[1.5px] transition-colors',
  'focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600',
  'placeholder:text-[#767676]',
  'disabled:bg-subtle disabled:text-muted',
  error ? 'border-danger-fg focus:ring-danger-fg/30 focus:border-danger-fg' : 'border-line-strong',
);

/**
 * Champ de saisie — min height 52px. Mandatory fields carry an accent dot after the label.
 */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, required, hint, isIdField, icon, trailing, className, id, ...props }, ref) => {
    const inputId = id ?? `input-${label.toLowerCase().replace(/\s+/g, '-')}`;

    return (
      <div className="space-y-1.5">
        <label
          htmlFor={inputId}
          className={clsx('block text-body-sm font-semibold text-heading', required && 'required-dot')}
        >
          {label}
        </label>

        <div className="relative">
          {icon && (
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none [&>svg]:w-5 [&>svg]:h-5" aria-hidden="true">
              {icon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            className={clsx(fieldClass(error), icon && 'pl-12', trailing && 'pr-12', isIdField && 'font-id tracking-wider', className)}
            aria-invalid={!!error}
            aria-describedby={error ? `${inputId}-error` : undefined}
            {...props}
          />
          {trailing && <span className="absolute right-2 top-1/2 -translate-y-1/2">{trailing}</span>}
        </div>

        {hint && !error && (
          <p className="text-body-sm text-muted">{hint}</p>
        )}

        {error && (
          <p id={`${inputId}-error`} className="text-body-sm font-medium text-danger-fg" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
