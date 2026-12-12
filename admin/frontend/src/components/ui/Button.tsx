import React from 'react';
import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'info';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  fullWidth?: boolean;
  children: React.ReactNode;
}

/**
 * Unified PDL-145T Button — Deep Teal (#06485A), Medium Blue (#0879B9), Lighter Teal hover (#0B647A)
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
        'inline-flex items-center justify-center gap-1.5 font-semibold rounded-lg transition-colors duration-150',
        'focus:outline-none focus:ring-2 focus:ring-offset-1',
        'disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer',

        // Sizes
        size === 'sm' && 'min-h-[36px] px-3 py-1.5 text-[12.5px]',
        size === 'md' && 'min-h-[42px] px-4 py-2 text-[13.5px]',
        size === 'lg' && 'min-h-[46px] px-5 py-2.5 text-[14.5px]',

        // Variants
        variant === 'primary' &&
          'bg-[#06485A] hover:bg-[#0B647A] active:bg-[#0879B9] text-white focus:ring-[#0879B9] shadow-card',
        variant === 'info' &&
          'bg-[#0879B9] hover:bg-[#0B647A] text-white focus:ring-[#0879B9] shadow-card',
        variant === 'secondary' &&
          'bg-white border border-[#D5D8EC] text-[#06485A] hover:bg-[#F5F6FC] hover:border-[#0879B9]/50 focus:ring-[#0879B9]',
        variant === 'ghost' &&
          'bg-transparent text-[#5A647A] hover:bg-[#E9EAF7] hover:text-[#06485A] focus:ring-[#0879B9]',
        variant === 'danger' &&
          'bg-[#DC2626] hover:bg-[#B91C1C] text-white focus:ring-[#DC2626] shadow-card',

        fullWidth && 'w-full',
        className
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}
