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
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-y-auto" role="dialog"
         aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={clsx('bg-white rounded-2xl shadow-soft w-full my-8', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant">
          <h2 className="text-headline-sm font-semibold text-primary-text">{title}</h2>
          <button onClick={onClose} aria-label="Fermer" className="text-on-surface-variant hover:text-ink">
            <X className="w-5 h-5" />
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
    <div className="flex items-start gap-2 bg-error-container p-3 rounded text-body-sm text-error" role="alert">
      <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
      <span>{message}</span>
    </div>
  );
}

const BADGE_STYLES = {
  green: 'bg-green-100 text-green-800',
  grey: 'bg-gray-200 text-gray-700',
  amber: 'bg-amber-100 text-amber-800',
  red: 'bg-red-100 text-red-800',
  blue: 'bg-blue-100 text-blue-800',
};

export function Badge({ tone, children }: { tone: keyof typeof BADGE_STYLES; children: ReactNode }) {
  return <span className={clsx('inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold', BADGE_STYLES[tone])}>{children}</span>;
}

export function StatusBadge({ status }: { status: 'ACTIVE' | 'INACTIVE' }) {
  return status === 'ACTIVE' ? <Badge tone="green">Actif</Badge> : <Badge tone="grey">Inactif</Badge>;
}

export function Pagination({ page, totalPages, total, onChange }: {
  page: number; totalPages: number; total: number; onChange: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-between text-body-sm text-on-surface-variant pt-4">
      <span>{total} résultat{total > 1 ? 's' : ''}</span>
      <div className="flex items-center gap-2">
        <button className="p-2 rounded disabled:opacity-30 hover:bg-gray-100" disabled={page <= 1}
                onClick={() => onChange(page - 1)} aria-label="Page précédente"><ChevronLeft className="w-4 h-4" /></button>
        <span>Page {page} / {totalPages}</span>
        <button className="p-2 rounded disabled:opacity-30 hover:bg-gray-100" disabled={page >= totalPages}
                onClick={() => onChange(page + 1)} aria-label="Page suivante"><ChevronRight className="w-4 h-4" /></button>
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
        <p className="text-body-md">
          Communiquez ce mot de passe à <strong>{username}</strong>. Il ne sera <strong>plus affiché</strong>.
          La personne devra le changer à sa première connexion.
        </p>
        <div className="flex items-center gap-3 bg-gray-50 border border-outline-variant rounded-lg px-4 py-3">
          <KeyRound className="w-5 h-5 text-on-surface-variant" />
          <code className="text-xl font-mono tracking-wider flex-1" data-testid="one-time-password">{password}</code>
          <button className="text-congo-azure flex items-center gap-1 text-body-sm"
                  onClick={() => { navigator.clipboard?.writeText(password); setCopied(true); }}>
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copié' : 'Copier'}
          </button>
        </div>
        <Button fullWidth onClick={onClose}>J'ai noté le mot de passe</Button>
      </div>
    </Modal>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        <h1 className="text-headline-md md:text-headline-lg font-bold text-primary-text">{title}</h1>
        {subtitle && <p className="text-body-md text-on-surface-variant mt-1">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('bg-white rounded-2xl shadow-soft p-4 md:p-6', className)}>{children}</div>;
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-body-sm">
        <thead>
          <tr className="border-b border-outline-variant text-on-surface-variant">
            {head.map((h) => <th key={h} className="py-3 pr-4 font-semibold whitespace-nowrap">{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {empty && <p className="text-center text-on-surface-variant py-10">Aucun résultat</p>}
    </div>
  );
}

export function formatDate(value: string | null, withTime = false) {
  if (!value) return '—';
  const d = new Date(value);
  return withTime ? d.toLocaleString('fr-FR') : d.toLocaleDateString('fr-FR');
}
