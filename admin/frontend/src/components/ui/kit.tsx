import { ReactNode, useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { AlertCircle, Check, ChevronLeft, ChevronRight, Copy, KeyRound, X } from 'lucide-react';
import { Button } from './Button';

export function Modal({ title, onClose, children, wide = false }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#043644]/55 backdrop-blur-[1px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={clsx(
          'bg-white rounded-xl border border-[#D5D8EC] shadow-xl w-full my-8 overflow-hidden',
          wide ? 'max-w-3xl' : 'max-w-lg'
        )}
      >
        <div className="flex items-center justify-between px-6 py-4 bg-[#06485A] text-white">
          <h2 className="text-[15.5px] font-bold tracking-tight">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-md text-white/80 hover:text-white hover:bg-[#0B647A] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      className="flex items-start gap-2.5 bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 rounded-lg text-[13px] text-[#DC2626] mb-4"
      role="alert"
    >
      <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
      <span className="font-medium">{message}</span>
    </div>
  );
}

const BADGE_STYLES = {
  green: 'bg-[#E6F4F1] text-[#0F766E] border border-[#B2DFD7]',
  grey: 'bg-[#EEF0FA] text-[#5A647A] border border-[#D5D8EC]',
  amber: 'bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]',
  red: 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]',
  blue: 'bg-[#E6F3FB] text-[#0879B9] border border-[#BAE0F5]',
  purple: 'bg-[#F3EBF7] text-[#4A1D6B] border border-[#DFC9EB]',
  teal: 'bg-[#E6F1F4] text-[#06485A] border border-[#BBD7DF]',
};

export function Badge({ tone, children }: { tone: keyof typeof BADGE_STYLES; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold', BADGE_STYLES[tone])}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: 'ACTIVE' | 'INACTIVE' }) {
  return status === 'ACTIVE' ? <Badge tone="green">Actif</Badge> : <Badge tone="grey">Inactif</Badge>;
}

export function Pagination({ page, totalPages, total, onChange }: {
  page: number; totalPages: number; total: number; onChange: (page: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#5A647A] pt-4 mt-2 border-t border-[#ECEEF8]">
      <span className="font-medium">
        <strong className="text-[#1B2432] tabular-nums">{new Intl.NumberFormat('fr-FR').format(total)}</strong>{' '}
        résultat{total > 1 ? 's' : ''}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          className="p-1.5 rounded-md border border-[#D5D8EC] bg-white text-[#06485A] disabled:opacity-35 hover:bg-[#E9EAF7] transition-colors cursor-pointer disabled:cursor-not-allowed"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          aria-label="Page précédente"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="px-2.5 py-1 rounded-md bg-[#F5F6FC] border border-[#E4E7F4] text-[12px] font-semibold text-[#1B2432] tabular-nums">
          Page {page} / {Math.max(1, totalPages)}
        </span>
        <button
          className="p-1.5 rounded-md border border-[#D5D8EC] bg-white text-[#06485A] disabled:opacity-35 hover:bg-[#E9EAF7] transition-colors cursor-pointer disabled:cursor-not-allowed"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
          aria-label="Page suivante"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

/** Shows a one-time password once, with a copy button; it cannot be displayed again. */
export function OneTimePassword({ username, password, onClose }: { username: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal title="Mot de passe provisoire" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-[13.5px] text-[#1B2432] leading-relaxed">
          Communiquez ce mot de passe à <strong className="text-[#06485A]">{username}</strong>. Il ne sera{' '}
          <strong>plus affiché</strong>. La personne devra le changer à sa première connexion.
        </p>
        <div className="flex items-center gap-3 bg-[#F5F6FC] border border-[#D5D8EC] rounded-lg px-4 py-3">
          <KeyRound className="w-5 h-5 text-[#9566A8] shrink-0" />
          <code className="text-lg font-mono font-bold text-[#06485A] tracking-wider flex-1" data-testid="one-time-password">
            {password}
          </code>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0879B9] hover:bg-[#0B647A] text-white text-xs font-semibold transition-colors cursor-pointer"
            onClick={() => {
              navigator.clipboard?.writeText(password);
              setCopied(true);
            }}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copié' : 'Copier'}
          </button>
        </div>
        <Button fullWidth onClick={onClose}>J'ai noté le mot de passe</Button>
      </div>
    </Modal>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-[#D5D8EC] shadow-card px-5 py-4 mb-4 flex flex-wrap items-center justify-between gap-4">
      <div>
        <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#0879B9]">
          Administration PDL-145T
        </span>
        <h1 className="text-[20px] md:text-[22px] font-extrabold text-[#1B2432] leading-tight mt-0.5">
          {title}
        </h1>
        {subtitle && <p className="text-[12.5px] text-[#5A647A] mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  accent = '#06485A',
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: ReactNode;
  accent?: string;
}) {
  return (
    <div className="bg-white rounded-xl border border-[#D5D8EC] shadow-card px-4 py-3.5 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#5A647A] truncate">{label}</p>
        <p className="text-[22px] font-extrabold text-[#1B2432] tabular-nums leading-tight mt-1">
          {typeof value === 'number' ? new Intl.NumberFormat('fr-FR').format(value) : value}
        </p>
        {hint && <p className="text-[11px] text-[#5A647A] mt-0.5 truncate">{hint}</p>}
      </div>
      <div
        className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
        style={{ backgroundColor: accent }}
      >
        {icon}
      </div>
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx('bg-white rounded-xl border border-[#D5D8EC] shadow-card p-4 md:p-5', className)}>
      {children}
    </div>
  );
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-[#E4E7F4]">
      <table className="w-full text-left text-[13px] border-collapse">
        <thead>
          <tr className="bg-[#EEF0FA] text-[#1B2432] text-[11.5px] font-bold uppercase tracking-wide border-b border-[#D5D8EC]">
            {head.map((h, i) => (
              <th key={`${h}-${i}`} className="py-2.5 px-3.5 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#ECEEF8] bg-white">{children}</tbody>
      </table>
      {empty && (
        <p className="text-center text-[#5A647A] text-[13px] py-10 bg-white">Aucun résultat</p>
      )}
    </div>
  );
}

export function formatDate(value: string | null, withTime = false) {
  if (!value) return '—';
  const d = new Date(value);
  return withTime ? d.toLocaleString('fr-FR') : d.toLocaleDateString('fr-FR');
}
