import { CalendarDays } from 'lucide-react';
import { FilterPills } from './Display';

export type PeriodKind = 'today' | 'month' | 'year' | 'range';
export interface Period { period: PeriodKind; from?: string; to?: string }

const OPTIONS: { value: PeriodKind; label: string }[] = [
  { value: 'today', label: "Aujourd'hui" },
  { value: 'month', label: 'Ce mois' },
  { value: 'year', label: 'Cette année' },
  { value: 'range', label: 'Période' },
];

/** Today's date as YYYY-MM-DD on this device. */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Reads ?period=&from=&to= (default: this month). */
export function readPeriod(params: URLSearchParams): Period {
  const p = params.get('period') as PeriodKind | null;
  if (p === 'range') return { period: 'range', from: params.get('from') ?? today(), to: params.get('to') ?? today() };
  return { period: p === 'today' || p === 'year' ? p : 'month' };
}

/** The period as query parameters, for the API and for links. */
export function periodParams(p: Period): URLSearchParams {
  const q = new URLSearchParams({ period: p.period });
  if (p.period === 'range' && p.from && p.to) { q.set('from', p.from); q.set('to', p.to); }
  return q;
}

/** "du 01/12/2026 au 31/12/2026" from the bounds the server applied. */
export function periodLabel(bounds?: { from: string; to: string }) {
  if (!bounds) return '';
  const f = (d: string) => d.split('-').reverse().join('/');
  return bounds.from === bounds.to ? `le ${f(bounds.from)}` : `du ${f(bounds.from)} au ${f(bounds.to)}`;
}

const dateField = 'min-h-[44px] rounded-pill border-[1.5px] border-line-strong bg-white pl-10 pr-4 text-body-sm text-heading '
  + 'focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600';

/** Period selector: today, this month, this year, or a range of dates (by date of birth). */
export function PeriodPicker({ value, onChange, idPrefix = 'period' }: {
  value: Period; onChange: (p: Period) => void; idPrefix?: string;
}) {
  const choose = (period: PeriodKind) => onChange(period === 'range'
    ? { period, from: value.from ?? today().slice(0, 8) + '01', to: value.to ?? today() }
    : { period });

  return (
    <div className="flex flex-col lg:flex-row lg:items-center gap-3">
      <FilterPills label="Période (date de naissance)" value={value.period} onChange={choose} options={OPTIONS} />
      {value.period === 'range' && (
        <div className="flex flex-wrap items-center gap-2">
          {(['from', 'to'] as const).map((k) => (
            <div key={k} className="relative">
              <label htmlFor={`${idPrefix}-${k}`} className="sr-only">{k === 'from' ? 'Du' : 'Au'}</label>
              <CalendarDays className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" aria-hidden="true" />
              <input
                id={`${idPrefix}-${k}`}
                type="date"
                value={value[k] ?? ''}
                max={k === 'from' ? value.to : undefined}
                min={k === 'to' ? value.from : undefined}
                onChange={(e) => e.target.value && onChange({ ...value, [k]: e.target.value })}
                className={dateField}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
