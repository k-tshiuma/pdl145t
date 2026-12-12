import { Fragment, useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, RotateCcw, ScrollText, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { usePaged } from '../services/hooks';
import { useMe } from '../stores/auth.store';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Badge, Card, ErrorBanner, formatDate, PageHeader, Pagination, StatCard, Table } from '../components/ui/kit';
import type { AuditEvent } from '../types';

interface ChainStatus { intact: boolean; firstBrokenSeq: number | null; events: number; checkedAt: string }

function ChainBanner() {
  const [status, setStatus] = useState<ChainStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.get('/admin/audit/verify').then(({ data }) => setStatus(data.data)).catch((err) => setError(errorMessage(err)));
  }, []);
  if (error) return <ErrorBanner message={error} />;
  if (!status) return null;
  return status.intact ? (
    <div className="flex items-center gap-2.5 bg-[#E6F4F1] border border-[#B2DFD7] text-[#0F766E] rounded-xl px-4 py-3 text-[13px] font-medium shadow-card">
      <ShieldCheck className="w-5 h-5 shrink-0" />
      <span>
        Journal intègre : <strong className="tabular-nums">{new Intl.NumberFormat('fr-FR').format(status.events)}</strong> événements vérifiés le {formatDate(status.checkedAt, true)}.
      </span>
    </div>
  ) : (
    <div className="flex items-center gap-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-[13px] font-semibold shadow-card" role="alert">
      <ShieldAlert className="w-5 h-5 shrink-0" />
      <span>Le journal a été modifié : la chaîne est rompue à l'événement n° {status.firstBrokenSeq}.</span>
    </div>
  );
}

const RESULT_TONE = { SUCCESS: 'green', FAILURE: 'red', PARTIAL: 'amber' } as const;

export function AuditPage() {
  const me = useMe();
  const [filters, setFilters] = useState({ action: '', actor: '', service: '', result: '', page: 1, limit: 50 });
  const { result, error } = usePaged<AuditEvent>('/admin/audit', filters);
  const [open, setOpen] = useState<number | null>(null);
  const seesAll = me?.role !== 'ADMIN';

  const pageRows = result?.data ?? [];
  const successCount = pageRows.filter((e) => e.result === 'SUCCESS').length;
  const failureCount = pageRows.filter((e) => e.result === 'FAILURE').length;
  const servicesCount = new Set(pageRows.map((e) => e.service)).size;
  const hasFilters = Boolean(filters.action || filters.actor || filters.service || filters.result);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Journal d'audit"
        subtitle={seesAll ? 'Toutes les actions enregistrées, des plus récentes aux plus anciennes' : 'Vos propres actions'}
      />

      {seesAll && <ChainBanner />}

      {/* Executive KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <StatCard
          label="Événements enregistrés"
          value={result?.total ?? 0}
          hint={hasFilters ? 'Résultats filtrés' : 'Journal immuable'}
          icon={<ScrollText className="w-4 h-4" />}
          accent="#06485A"
        />
        <StatCard
          label="Succès (page)"
          value={successCount}
          hint={`Sur ${pageRows.length} lignes affichées`}
          icon={<CheckCircle2 className="w-4 h-4" />}
          accent="#0879B9"
        />
        <StatCard
          label="Échecs (page)"
          value={failureCount}
          hint="Tentatives refusées ou erreurs"
          icon={<AlertTriangle className="w-4 h-4" />}
          accent="#9566A8"
        />
        <StatCard
          label="Services tracés (page)"
          value={servicesCount}
          hint="Administration, Naissances, Stats"
          icon={<Activity className="w-4 h-4" />}
          accent="#4A1D6B"
        />
      </div>

      <Card>
        <div className="bg-[#F5F6FC] border border-[#E4E7F4] rounded-lg p-3.5 mb-4">
          <div className="grid md:grid-cols-4 gap-3">
            <Input
              label="Action"
              placeholder="ex: LOGIN, STAFF_CREATED"
              value={filters.action}
              onChange={(e) => setFilters({ ...filters, action: e.target.value, page: 1 })}
            />
            {seesAll && (
              <Input
                label="Utilisateur"
                placeholder="Identifiant"
                value={filters.actor}
                onChange={(e) => setFilters({ ...filters, actor: e.target.value, page: 1 })}
              />
            )}
            <Select
              label="Service"
              placeholder="Tous"
              value={filters.service}
              options={[
                { value: 'admin', label: 'Administration' },
                { value: 'births', label: 'Naissances' },
                { value: 'statistics', label: 'Statistiques' },
                { value: 'legacy', label: 'Historique (SQLite)' },
              ]}
              onChange={(e) => setFilters({ ...filters, service: e.target.value, page: 1 })}
            />
            <Select
              label="Résultat"
              placeholder="Tous"
              value={filters.result}
              options={[{ value: 'SUCCESS', label: 'Succès' }, { value: 'FAILURE', label: 'Échec' }]}
              onChange={(e) => setFilters({ ...filters, result: e.target.value, page: 1 })}
            />
          </div>
          {hasFilters && (
            <div className="mt-2.5 flex justify-end">
              <button
                type="button"
                onClick={() => setFilters({ action: '', actor: '', service: '', result: '', page: 1, limit: 50 })}
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0879B9] hover:text-[#06485A] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Réinitialiser les filtres
              </button>
            </div>
          )}
        </div>

        <ErrorBanner message={error} />

        <Table head={['N°', 'Date', 'Utilisateur', 'Action', 'Élément', 'Résultat']} empty={result?.data.length === 0}>
          {result?.data.map((e) => (
            <Fragment key={e.id}>
              <tr
                onClick={() => setOpen(open === e.id ? null : e.id)}
                className={`cursor-pointer transition-colors ${open === e.id ? 'bg-[#E9EAF7]/70' : 'hover:bg-[#F5F6FC]'}`}
              >
                <td className="py-2.5 px-3.5 text-[#5A647A] tabular-nums">{e.seq}</td>
                <td className="py-2.5 px-3.5 whitespace-nowrap tabular-nums text-[#1B2432]">{formatDate(e.occurred_at, true)}</td>
                <td className="py-2.5 px-3.5 font-medium text-[#06485A]">
                  {e.actor_username ?? <span className="text-[#5A647A] font-normal">{e.actor_type.toLowerCase()}</span>}
                </td>
                <td className="py-2.5 px-3.5 font-mono text-[12px] font-semibold text-[#4A1D6B]">{e.action}</td>
                <td className="py-2.5 px-3.5 text-[#5A647A]">{e.entity_type ?? '—'}</td>
                <td className="py-2.5 px-3.5">
                  <Badge tone={RESULT_TONE[e.result]}>{e.result === 'SUCCESS' ? 'Succès' : 'Échec'}</Badge>
                </td>
              </tr>
              {open === e.id && (
                <tr className="bg-[#F5F6FC]">
                  <td colSpan={6} className="p-4 text-xs space-y-1.5 border-t border-[#D5D8EC]">
                    <p className="text-[#1B2432]">
                      <strong className="text-[#06485A]">Service :</strong> {e.service} ·{' '}
                      <strong className="text-[#06485A]">IP :</strong> {e.ip_address ?? '—'} ·{' '}
                      <strong className="text-[#06485A]">Élément :</strong> <span className="font-mono">{e.entity_id ?? '—'}</span>
                    </p>
                    {e.error_message && (
                      <p className="text-[#DC2626]">
                        <strong>Erreur :</strong> {e.error_message}
                      </p>
                    )}
                    {e.old_values && (
                      <p className="text-[#5A647A] break-all">
                        <strong className="text-[#06485A]">Avant :</strong>{' '}
                        <code className="bg-white px-1.5 py-0.5 rounded border border-[#E4E7F4]">{JSON.stringify(e.old_values)}</code>
                      </p>
                    )}
                    {e.new_values && (
                      <p className="text-[#5A647A] break-all">
                        <strong className="text-[#06485A]">Après :</strong>{' '}
                        <code className="bg-white px-1.5 py-0.5 rounded border border-[#E4E7F4]">{JSON.stringify(e.new_values)}</code>
                      </p>
                    )}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </Table>
        {result && (
          <Pagination
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
            onChange={(page) => setFilters({ ...filters, page })}
          />
        )}
      </Card>
    </div>
  );
}
