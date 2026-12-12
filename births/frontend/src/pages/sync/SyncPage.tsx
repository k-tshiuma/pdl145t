import { useCallback, useEffect, useState } from 'react';
import { CloudOff, RefreshCw, Trash2, KeyRound, CheckCircle2, Download } from 'lucide-react';
import { api } from '../../services/api';
import * as outbox from '../../offline/outbox';
import { flush, refreshCounts, retry, useOfflineStore } from '../../offline/sync';
import { Button } from '../../components/ui/Button';
import { Card, Notice } from '../../components/ui/Card';
import { Avatar, PageHeader, StatPair, StatusChip } from '../../components/ui/Display';
import { Input } from '../../components/ui/Input';

const STATUS_LABELS: Record<string, string> = {
  created: 'Validé', saved_as_draft: 'En attente de confirmation', already_received: 'Déjà reçu',
};

/**
 * Registrations kept on this device: waiting to be sent, or refused by the server.
 * Also lists what was sent during this session, and recovers entries saved under an
 * older password.
 */
export function SyncPage() {
  const { key, salt, username, pending, rejected, olderLocked, syncing, lastSyncAt, authNeeded, results } = useOfflineStore();
  const [items, setItems] = useState<outbox.OpenedEntry[] | null>(null);
  const [oldPassword, setOldPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (key && salt && username) setItems(await outbox.opened(username, key, salt));
  }, [key, salt, username]);

  useEffect(() => { void load(); }, [load, pending, rejected, lastSyncAt]);

  const syncNow = async () => { await flush(true); await load(); };

  const discard = async (entry: outbox.OpenedEntry) => {
    if (!confirm(`Supprimer définitivement l'enregistrement de ${entry.summary.child} de cet appareil ?`)) return;
    await outbox.remove(entry.client_id);
    await refreshCounts();
    await load();
  };

  const recover = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const n = await outbox.recover(username!, oldPassword, key!, salt!);
      setMessage(`${n} enregistrement(s) récupéré(s).`);
      setOldPassword('');
      await refreshCounts();
      await flush();
    } catch {
      setMessage('Ancien mot de passe incorrect.');
    }
  };

  const sent = Object.values(results).filter((r) => r.status !== 'rejected');

  const downloadPdf = async (birthId: string) => {
    const response = await api.get(`/births/${birthId}/certificate/pdf`, { responseType: 'blob' });
    const url = URL.createObjectURL(new Blob([response.data]));
    const link = document.createElement('a');
    link.href = url;
    link.download = `acte_naissance_${birthId}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-3xl mx-auto py-5 md:py-8 space-y-4">
      <PageHeader back title="Synchronisation" description={
        <>
          {pending} en attente · {rejected} refusé(s)
          {lastSyncAt && ` · dernier envoi ${new Date(lastSyncAt).toLocaleTimeString('fr-FR')}`}
        </>
      } />

      <Card className="p-4 sm:p-5 space-y-4">
        <StatPair items={[
          { label: 'En attente', value: pending, tone: pending > 0 ? 'warn' : 'accent' },
          { label: 'Refusé(s)', value: rejected, tone: rejected > 0 ? 'danger' : 'accent' },
          { label: 'Envoyés', value: sent.length, tone: 'ok' },
        ]} />
        <div className="flex sm:justify-end">
          <Button onClick={syncNow} loading={syncing} size="lg" className="gap-2 w-full sm:w-auto" data-testid="sync-now">
            <RefreshCw className="w-5 h-5" /> Synchroniser maintenant
          </Button>
        </div>
      </Card>

      {authNeeded && (
        <Notice tone="warn" role="alert">
          Votre session a expiré. Reconnectez-vous en ligne pour envoyer les enregistrements :
          ils restent conservés sur cet appareil.
        </Notice>
      )}

      {olderLocked > 0 && (
        <form onSubmit={recover} className="bg-white rounded-card shadow-card p-4 sm:p-5 space-y-3">
          <p className="text-body-md flex items-center gap-2"><KeyRound className="w-5 h-5 text-accent-700" />
            {olderLocked} enregistrement(s) ont été enregistrés avec votre ancien mot de passe.
          </p>
          <Input label="Ancien mot de passe" type="password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} />
          <Button type="submit" size="sm">Récupérer</Button>
          {message && <p className="text-body-sm">{message}</p>}
        </form>
      )}

      <section className="bg-white rounded-card shadow-card divide-y divide-line">
        {items === null && <p className="p-6 text-center text-muted">Chargement…</p>}
        {items?.length === 0 && (
          <p className="p-6 text-center text-muted">Aucun enregistrement en attente sur cet appareil.</p>
        )}
        {items?.map((e) => (
          <div key={e.client_id} className="p-4 flex flex-wrap items-center gap-3" data-testid="outbox-item">
            <Avatar name={e.summary.child} tone={e.status === 'rejected' ? 'danger' : 'warn'} />
            <div className="flex-1 min-w-[12rem]">
              <p className="font-bold text-heading flex flex-wrap items-center gap-2">
                {e.summary.child}
                <StatusChip tone={e.status === 'rejected' ? 'danger' : 'warn'} icon={<CloudOff />}>
                  {e.status === 'rejected' ? 'Refusé' : 'En attente'}
                </StatusChip>
              </p>
              <p className="text-body-sm text-muted">
                Naissance {e.summary.birth.replace('T', ' ')}{e.summary.mother && ` · mère ${e.summary.mother}`}
                {' · '}saisi le {new Date(e.created_at).toLocaleString('fr-FR')}
              </p>
              {e.status === 'rejected'
                ? <p className="text-body-sm text-danger-fg mt-1">Refusé : {e.error}</p>
                : e.attempts > 0 && <p className="text-body-sm text-muted mt-1">{e.attempts} tentative(s) — nouvel essai automatique</p>}
            </div>
            {e.status === 'rejected' && (
              <>
                <Button size="sm" variant="secondary" onClick={async () => { await retry(e); await load(); }}>Réessayer</Button>
                <Button size="sm" variant="ghost" onClick={() => discard(e)} aria-label="Supprimer"><Trash2 className="w-4 h-4" /></Button>
              </>
            )}
          </div>
        ))}
      </section>

      {sent.length > 0 && (
        <section className="bg-white rounded-card shadow-card p-4 sm:p-5 space-y-1">
          <h2 className="text-headline-sm font-bold text-heading mb-2">Envoyés pendant cette session</h2>
          {sent.map((r) => (
            <div key={r.client_id} className="text-body-sm flex flex-wrap items-center gap-3 py-2 border-t border-line first-of-type:border-0" data-testid="sent-item">
              <span className="w-9 h-9 rounded-full bg-ok-bg text-ok-fg flex items-center justify-center shrink-0" aria-hidden="true">
                <CheckCircle2 className="w-5 h-5" />
              </span>
              <span className="flex-1">
                {r.summary?.child && <strong>{r.summary.child} · </strong>}
                {STATUS_LABELS[r.status]}{r.child_system_id && ` — ${r.child_system_id}`}
              </span>
              {r.certificate_id && r.birth_id && (
                <Button size="sm" variant="secondary" className="gap-1" onClick={() => downloadPdf(r.birth_id!)}>
                  <Download className="w-4 h-4" /> Acte (PDF)
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
