import { Fragment, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { usePaged } from '../services/hooks';
import { useMe } from '../stores/auth.store';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Badge, Card, ErrorBanner, formatDate, PageHeader, Pagination, Table } from '../components/ui/kit';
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
    <div className="flex items-center gap-2 bg-green-50 text-green-800 rounded-lg p-3 mb-4 text-body-sm">
      <ShieldCheck className="w-5 h-5" /> Journal intègre : {status.events} événements vérifiés le {formatDate(status.checkedAt, true)}.
    </div>
  ) : (
    <div className="flex items-center gap-2 bg-error-container text-error rounded-lg p-3 mb-4 text-body-sm" role="alert">
      <ShieldAlert className="w-5 h-5" /> Le journal a été modifié : la chaîne est rompue à l'événement n° {status.firstBrokenSeq}.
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

  return (
    <>
      <PageHeader title="Journal d'audit"
                  subtitle={seesAll ? 'Toutes les actions enregistrées, des plus récentes aux plus anciennes' : 'Vos propres actions'} />
      {seesAll && <ChainBanner />}
      <Card>
        <div className="grid md:grid-cols-4 gap-3 mb-4">
          <Input label="Action" placeholder="ex: LOGIN, STAFF_CREATED" value={filters.action}
                 onChange={(e) => setFilters({ ...filters, action: e.target.value, page: 1 })} />
          {seesAll && <Input label="Utilisateur" value={filters.actor}
                             onChange={(e) => setFilters({ ...filters, actor: e.target.value, page: 1 })} />}
          <Select label="Service" placeholder="Tous" value={filters.service}
                  options={[{ value: 'admin', label: 'Administration' }, { value: 'births', label: 'Naissances' },
                            { value: 'statistics', label: 'Statistiques' }, { value: 'legacy', label: 'Historique (SQLite)' }]}
                  onChange={(e) => setFilters({ ...filters, service: e.target.value, page: 1 })} />
          <Select label="Résultat" placeholder="Tous" value={filters.result}
                  options={[{ value: 'SUCCESS', label: 'Succès' }, { value: 'FAILURE', label: 'Échec' }]}
                  onChange={(e) => setFilters({ ...filters, result: e.target.value, page: 1 })} />
        </div>
        <ErrorBanner message={error} />
        <Table head={['N°', 'Date', 'Utilisateur', 'Action', 'Élément', 'Résultat']} empty={result?.data.length === 0}>
          {result?.data.map((e) => (
            <Fragment key={e.id}>
              <tr onClick={() => setOpen(open === e.id ? null : e.id)} className="border-b border-outline-variant/50 cursor-pointer hover:bg-gray-50">
                <td className="py-2 pr-4 text-on-surface-variant">{e.seq}</td>
                <td className="py-2 pr-4 whitespace-nowrap">{formatDate(e.occurred_at, true)}</td>
                <td className="py-2 pr-4">{e.actor_username ?? <span className="text-on-surface-variant">{e.actor_type.toLowerCase()}</span>}</td>
                <td className="py-2 pr-4 font-mono text-xs">{e.action}</td>
                <td className="py-2 pr-4">{e.entity_type ?? '—'}</td>
                <td className="py-2 pr-4"><Badge tone={RESULT_TONE[e.result]}>{e.result === 'SUCCESS' ? 'Succès' : 'Échec'}</Badge></td>
              </tr>
              {open === e.id && (
                <tr className="bg-gray-50">
                  <td colSpan={6} className="p-4 text-xs space-y-1">
                    <p><strong>Service :</strong> {e.service} · <strong>IP :</strong> {e.ip_address ?? '—'} · <strong>Élément :</strong> {e.entity_id ?? '—'}</p>
                    {e.error_message && <p><strong>Erreur :</strong> {e.error_message}</p>}
                    {e.old_values && <p><strong>Avant :</strong> <code>{JSON.stringify(e.old_values)}</code></p>}
                    {e.new_values && <p><strong>Après :</strong> <code>{JSON.stringify(e.new_values)}</code></p>}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </Table>
        {result && <Pagination page={result.page} totalPages={result.totalPages} total={result.total}
                               onChange={(page) => setFilters({ ...filters, page })} />}
      </Card>
    </>
  );
}
