import React from 'react';
import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';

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
    const autoId = React.useId();
    const selectId = id ?? `select-${autoId}`;

    return (
      <div className="space-y-1">
        <label
          htmlFor={selectId}
          className={clsx(
            'block text-[12.5px] font-semibold text-[#1B2432]',
            required && 'required-dot'
          )}
        >
          {label}
        </label>

        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            className={clsx(
              'w-full min-h-[42px] px-3.5 py-2 pr-9 appearance-none cursor-pointer',
              'border rounded-lg bg-white text-[13.5px] text-[#1B2432]',
              'focus:outline-none focus:ring-2 focus:ring-[#0879B9]/20 focus:border-[#0879B9]',
              'disabled:bg-[#F5F6FC] disabled:text-[#5A647A] disabled:cursor-not-allowed',
              'transition-colors',
              error
                ? 'border-[#DC2626] focus:ring-[#DC2626]/20 focus:border-[#DC2626]'
                : 'border-[#D5D8EC]',
              className
            )}
            aria-invalid={!!error}
            {...props}
          >
            {placeholder && (
              <option value="" disabled={required}>
                {placeholder}
              </option>
            )}
            {options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5A647A] pointer-events-none" />
        </div>

        {error && (
          <p className="text-[12px] text-[#DC2626] font-medium" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';
