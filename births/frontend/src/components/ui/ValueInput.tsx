import React from 'react';
import { clsx } from 'clsx';

interface ValueInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  unit?: string;
  icon?: React.ReactNode;
}

/**
 * Clinical value in the "value card" style: label on the left, a large number field on the
 * right. A plain <input>, so form registration and validation work as with Input.
 */
export const ValueInput = React.forwardRef<HTMLInputElement, ValueInputProps>(
  ({ label, unit, icon, id, className, ...props }, ref) => {
    const inputId = id ?? `input-${label.toLowerCase().replace(/\s+/g, '-')}`;
    return (
      <div className="flex items-center gap-3 bg-subtle rounded-tile p-3 pl-4">
        {icon && (
          <span aria-hidden="true" className="w-10 h-10 rounded-2xl bg-white text-accent-700 flex items-center justify-center shrink-0 [&>svg]:w-5 [&>svg]:h-5">
            {icon}
          </span>
        )}
        <label htmlFor={inputId} className="flex-1 min-w-0 text-body-sm font-semibold text-heading leading-snug">
          {label}
        </label>
        <div className="flex items-baseline gap-1">
          <input
            ref={ref}
            id={inputId}
            className={clsx(
              'w-20 sm:w-24 min-h-[56px] px-2 rounded-field bg-white border-[1.5px] border-line-strong',
              'text-kpi-sm text-accent-600 text-right',
              'focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600',
              'placeholder:text-[#767676] placeholder:text-body-md placeholder:font-medium',
              className,
            )}
            {...props}
          />
          {unit && <span className="text-body-md font-semibold text-muted w-7">{unit}</span>}
        </div>
      </div>
    );
  }
);

ValueInput.displayName = 'ValueInput';
