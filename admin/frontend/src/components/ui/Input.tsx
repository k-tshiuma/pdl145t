import React from 'react';
import { clsx } from 'clsx';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  required?: boolean;
  hint?: string;
  isIdField?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, required, hint, isIdField, className, id, ...props }, ref) => {
    const autoId = React.useId();
    const inputId = id ?? `input-${autoId}`;

    return (
      <div className="space-y-1">
        <label
          htmlFor={inputId}
          className={clsx(
            'block text-[12.5px] font-semibold text-[#1B2432]',
            required && 'required-dot'
          )}
        >
          {label}
        </label>

        <input
          ref={ref}
          id={inputId}
          className={clsx(
            'w-full min-h-[42px] px-3.5 py-2',
            'border rounded-lg bg-white text-[13.5px] text-[#1B2432]',
            'focus:outline-none focus:ring-2 focus:ring-[#0879B9]/20 focus:border-[#0879B9]',
            'placeholder:text-[#5A647A]/60',
            'disabled:bg-[#F5F6FC] disabled:text-[#5A647A]',
            'transition-colors',
            error
              ? 'border-[#DC2626] focus:ring-[#DC2626]/20 focus:border-[#DC2626]'
              : 'border-[#D5D8EC]',
            isIdField && 'font-id tracking-wider',
            className
          )}
          aria-invalid={!!error}
          aria-describedby={error ? `${inputId}-error` : undefined}
          {...props}
        />

        {hint && !error && (
          <p className="text-[11.5px] text-[#5A647A]">{hint}</p>
        )}

        {error && (
          <p id={`${inputId}-error`} className="text-[12px] text-[#DC2626] font-medium" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
