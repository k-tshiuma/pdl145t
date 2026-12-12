import { forwardRef } from 'react';
import clsx from 'clsx';

export interface RadioOption {
  value: string;
  label: string;
}

export interface RadioGroupProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  options: RadioOption[];
  error?: string;
}

/**
 * Radio buttons drawn as pills. The native radio input stays in the page (visually hidden),
 * so keyboard use, form registration and validation are unchanged.
 */
export const RadioGroup = forwardRef<HTMLInputElement, RadioGroupProps>(
  ({ label, options, error, className, name, ...props }, ref) => {
    return (
      <div className={clsx('flex flex-col gap-1.5', className)}>
        <span className="text-body-sm font-semibold text-heading">
          {label}
        </span>
        <div className="flex flex-wrap gap-2 mt-0.5">
          {options.map((opt) => (
            <label key={opt.value} className="relative cursor-pointer">
              <input
                type="radio"
                value={opt.value}
                name={name}
                ref={ref}
                className="peer sr-only"
                {...props}
              />
              <span
                className={clsx(
                  'inline-flex items-center min-h-[44px] px-4 rounded-pill text-body-sm font-semibold transition-colors',
                  'bg-white border-[1.5px] border-line-strong text-heading hover:bg-subtle',
                  'peer-checked:bg-accent-600 peer-checked:border-accent-600 peer-checked:text-white',
                  'peer-focus-visible:ring-2 peer-focus-visible:ring-accent-600 peer-focus-visible:ring-offset-2',
                )}
              >
                {opt.label}
              </span>
            </label>
          ))}
        </div>
        {error && <span className="text-body-sm font-medium text-danger-fg">{error}</span>}
      </div>
    );
  }
);

RadioGroup.displayName = 'RadioGroup';
