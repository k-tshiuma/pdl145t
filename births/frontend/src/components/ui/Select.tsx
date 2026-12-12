import React from 'react';
import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';
import { fieldClass } from './Input';

interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label: string;
  options: SelectOption[];
  error?: string;
  required?: boolean;
  placeholder?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, options, error, required, placeholder, className, id, ...props }, ref) => {
    const selectId = id ?? `select-${label.toLowerCase().replace(/\s+/g, '-')}`;

    return (
      <div className="space-y-1.5">
        <label
          htmlFor={selectId}
          className={clsx('block text-body-sm font-semibold text-heading', required && 'required-dot')}
        >
          {label}
        </label>

        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            className={clsx(fieldClass(error), 'pr-10 appearance-none', className)}
            aria-invalid={!!error}
            {...props}
          >
            {placeholder && (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted pointer-events-none" />
        </div>

        {error && (
          <p className="text-body-sm font-medium text-danger-fg" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';
