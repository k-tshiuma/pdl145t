import React from 'react';
import { clsx } from 'clsx';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { BackToDashboard } from '../layout/BackToDashboard';
import { IconTile } from './Card';

/** Legal / operational status chip. The accent tone is for counts only, never a legal state. */
export function StatusChip({ tone, icon, children, className, ...props }: {
  tone: 'warn' | 'ok' | 'danger' | 'neutral' | 'accent';
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
} & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-pill px-3 py-1 text-label-md whitespace-nowrap',
        tone === 'warn' && 'bg-warn-bg text-warn-fg',
        tone === 'ok' && 'bg-ok-bg text-ok-fg',
        tone === 'danger' && 'bg-danger-bg text-danger-fg',
        tone === 'neutral' && 'bg-subtle text-heading',
        tone === 'accent' && 'bg-accent-50 text-accent-700',
        className,
      )}
      {...props}
    >
      {icon && <span className="[&>svg]:w-3.5 [&>svg]:h-3.5" aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}

/** Initials in a tinted circle. */
export function Avatar({ name, tone = 'accent', size = 'md' }: {
  name: string; tone?: 'accent' | 'warn' | 'ok' | 'danger' | 'neutral'; size?: 'md' | 'lg';
}) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'inline-flex items-center justify-center rounded-full font-bold shrink-0',
        size === 'md' ? 'w-11 h-11 text-body-sm' : 'w-14 h-14 text-headline-sm',
        tone === 'accent' && 'bg-accent-100 text-accent-700',
        tone === 'warn' && 'bg-warn-bg text-warn-fg',
        tone === 'ok' && 'bg-ok-bg text-ok-fg',
        tone === 'danger' && 'bg-danger-bg text-danger-fg',
        tone === 'neutral' && 'bg-subtle text-heading',
      )}
    >
      {initials}
    </span>
  );
}

/**
 * Value card: label, then an oversized number (accent-600, AA on white).
 * With `to`, the whole card is a link (e.g. to the list behind a dashboard figure).
 */
export function ValueCard({ label, value, hint, icon, to, className, ...props }: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ReactNode; to?: string; className?: string;
} & React.HTMLAttributes<HTMLDivElement>) {
  const body = (
    <>
      <div className="flex items-center gap-2.5">
        {icon && <IconTile icon={icon} size="sm" />}
        <p className="text-body-sm font-semibold text-muted leading-tight flex-1">{label}</p>
        {to && <ChevronRight className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />}
      </div>
      <p className="text-kpi-sm sm:text-kpi text-accent-600">{value}</p>
      {hint && <p className="text-body-sm text-muted -mt-2">{hint}</p>}
    </>
  );
  const box = 'bg-white rounded-card shadow-card p-4 sm:p-5 flex flex-col gap-3';
  if (to) {
    return (
      <Link to={to} {...(props as React.AnchorHTMLAttributes<HTMLAnchorElement>)} className={clsx(box, 'transition hover:-translate-y-0.5 hover:shadow-float focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2', className)}>
        {body}
      </Link>
    );
  }
  return <div className={clsx(box, className)} {...props}>{body}</div>;
}

/** Pair of figures in a grey panel ("Last nap / Awake time" layout). */
export function StatPair({ items }: { items: { label: string; value: React.ReactNode; tone?: 'accent' | 'warn' | 'ok' | 'danger' }[] }) {
  return (
    <div className="grid grid-cols-3 gap-2 bg-subtle rounded-tile p-4">
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <p className="text-body-sm text-muted font-medium truncate">{it.label}</p>
          <p className={clsx(
            'text-kpi-sm',
            (!it.tone || it.tone === 'accent') && 'text-accent-700',
            it.tone === 'warn' && 'text-warn-fg',
            it.tone === 'ok' && 'text-ok-fg',
            it.tone === 'danger' && 'text-danger-fg',
          )}>{it.value}</p>
        </div>
      ))}
    </div>
  );
}

/** Horizontally scrollable filter pills. */
export function FilterPills<T extends string>({ options, value, onChange, label }: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 py-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={clsx(
              'shrink-0 inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-pill text-body-sm font-semibold transition-colors',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2',
              active ? 'bg-accent-600 text-white shadow-float' : 'bg-white text-heading hover:bg-subtle',
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span className={clsx('rounded-pill px-1.5 text-label-md', active ? 'bg-white/25' : 'bg-subtle text-muted')}>
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Page title bar: optional back link, title, description, and actions on the right. */
export function PageHeader({ title, description, back, right }: {
  title: string; description?: React.ReactNode; back?: boolean; right?: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      {back && <BackToDashboard />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-headline-lg-mobile sm:text-headline-lg font-bold text-heading">{title}</h1>
          {description && <p className="text-body-md text-heading/80 mt-1 max-w-2xl">{description}</p>}
        </div>
        {right}
      </div>
    </div>
  );
}

/** Empty / loading message in a card. */
export function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="bg-white rounded-card shadow-card p-6 text-center text-muted">{children}</p>;
}

/** Title of a registration step (sits on the peach page). */
export function StepTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-headline-lg-mobile sm:text-headline-lg font-bold text-heading">{title}</h2>
      {children && <div className="text-body-md text-heading/80 mt-1">{children}</div>}
    </div>
  );
}
