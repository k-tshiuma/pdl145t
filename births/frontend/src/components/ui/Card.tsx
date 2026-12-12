import React from 'react';
import { clsx } from 'clsx';

type Tone = 'accent' | 'warn' | 'ok' | 'danger' | 'neutral';

const TILE_TONES: Record<Tone, string> = {
  accent: 'bg-accent-50 text-accent-700',
  warn: 'bg-warn-bg text-warn-fg',
  ok: 'bg-ok-bg text-ok-fg',
  danger: 'bg-danger-bg text-danger-fg',
  neutral: 'bg-subtle text-heading',
};

/** A lucide icon on a soft tinted rounded square. */
export function IconTile({ icon, tone = 'accent', size = 'md', className }: {
  icon: React.ReactNode; tone?: Tone; size?: 'sm' | 'md' | 'lg'; className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'inline-flex items-center justify-center shrink-0',
        size === 'sm' && 'w-9 h-9 rounded-xl [&>svg]:w-[18px] [&>svg]:h-[18px]',
        size === 'md' && 'w-11 h-11 rounded-2xl [&>svg]:w-5 [&>svg]:h-5',
        size === 'lg' && 'w-16 h-16 rounded-tile [&>svg]:w-8 [&>svg]:h-8',
        TILE_TONES[tone],
        className,
      )}
    >
      {icon}
    </span>
  );
}

/** White app surface: 24px radius, soft shadow. */
export function Card({ as: Tag = 'div', className, children, ...props }: {
  as?: 'div' | 'section' | 'article' | 'form' | 'aside';
  className?: string;
  children: React.ReactNode;
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag className={clsx('bg-white rounded-card shadow-card', className)} {...props}>
      {children}
    </Tag>
  );
}

/** Card with a titled header (icon tile + title + optional description). */
export function SectionCard({ title, description, icon, tone = 'accent', right, className, children }: {
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: Tone;
  right?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card as="section" className={clsx('p-4 sm:p-5 space-y-4', className)}>
      <div className="flex items-center gap-3">
        {icon && <IconTile icon={icon} tone={tone} />}
        <div className="flex-1 min-w-0">
          <h3 className="text-headline-sm font-bold text-heading">{title}</h3>
          {description && <p className="text-body-sm text-muted">{description}</p>}
        </div>
        {right}
      </div>
      {children}
    </Card>
  );
}

/** Coloured notice for states (pre-registration, offline, errors, success). */
export function Notice({ tone = 'warn', icon, className, children, ...props }: {
  tone?: 'warn' | 'ok' | 'danger' | 'neutral';
  icon?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={clsx(
        'flex items-start gap-2.5 rounded-field border px-4 py-3 text-body-sm',
        tone === 'warn' && 'bg-warn-bg border-warn-line text-warn-fg',
        tone === 'ok' && 'bg-ok-bg border-ok-line text-ok-fg',
        tone === 'danger' && 'bg-danger-bg border-danger-line text-danger-fg',
        tone === 'neutral' && 'bg-subtle border-line text-heading',
        className,
      )}
      {...props}
    >
      {icon && <span className="shrink-0 mt-0.5 [&>svg]:w-4 [&>svg]:h-4" aria-hidden="true">{icon}</span>}
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}
