import { useCallback, useEffect, useState } from 'react';
import { CloudOff, RefreshCw, Trash2, KeyRound, CheckCircle2, Download } from 'lucide-react';
import { api } from '../../services/api';
import * as outbox from '../../offline/outbox';
import { flush, refreshCounts, retry, useOfflineStore } from '../../offline/sync';
import { Button } from '../../components/ui/Button';
import { BackToDashboard } from '../../components/layout/BackToDashboard';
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
    <div className="max-w-3xl mx-auto py-6 space-y-6">
      <BackToDashboard />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-headline-lg text-sovereign-navy">Synchronisation</h1>
          <p className="text-body-md text-on-surface-variant">
            {pending} en attente · {rejected} refusé(s)
            {lastSyncAt && ` · dernier envoi ${new Date(lastSyncAt).toLocaleTimeString('fr-FR')}`}
          </p>
        </div>
        <Button onClick={syncNow} loading={syncing} className="gap-2" data-testid="sync-now">
          <RefreshCw className="w-4 h-4" /> Synchroniser maintenant
        </Button>
      </div>

      {authNeeded && (
        <div className="bg-golden-yellow/20 border border-golden-yellow rounded-lg p-4 text-body-sm" role="alert">
          Votre session a expiré. Reconnectez-vous en ligne pour envoyer les enregistrements :
          ils restent conservés sur cet appareil.
        </div>
      )}

      {olderLocked > 0 && (
        <form onSubmit={recover} className="bg-white rounded-2xl shadow-soft p-5 space-y-3">
          <p className="text-body-md flex items-center gap-2"><KeyRound className="w-5 h-5" />
            {olderLocked} enregistrement(s) ont été enregistrés avec votre ancien mot de passe.
          </p>
          <Input label="Ancien mot de passe" type="password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} />
          <Button type="submit" size="sm">Récupérer</Button>
          {message && <p className="text-body-sm">{message}</p>}
        </form>
      )}

      <section className="bg-white rounded-2xl shadow-soft divide-y divide-outline-variant/50">
        {items === null && <p className="p-6 text-center text-on-surface-variant">Chargement…</p>}
        {items?.length === 0 && (
          <p className="p-6 text-center text-on-surface-variant">Aucun enregistrement en attente sur cet appareil.</p>
        )}
        {items?.map((e) => (
          <div key={e.client_id} className="p-4 flex flex-wrap items-center gap-3" data-testid="outbox-item">
            <CloudOff className={e.status === 'rejected' ? 'w-5 h-5 text-error' : 'w-5 h-5 text-golden-yellow'} />
            <div className="flex-1 min-w-[12rem]">
              <p className="font-semibold text-ink">{e.summary.child}</p>
              <p className="text-body-sm text-on-surface-variant">
                Naissance {e.summary.birth.replace('T', ' ')}{e.summary.mother && ` · mère ${e.summary.mother}`}
                {' · '}saisi le {new Date(e.created_at).toLocaleString('fr-FR')}
              </p>
              {e.status === 'rejected'
                ? <p className="text-body-sm text-error mt-1">Refusé : {e.error}</p>
                : e.attempts > 0 && <p className="text-body-sm text-on-surface-variant mt-1">{e.attempts} tentative(s) — nouvel essai automatique</p>}
            </div>
            {e.status === 'rejected' && (
              <>
                <Button size="sm" variant="secondary" onClick={async () => { await retry(e); await load(); }}>Réessayer</Button>
                <Button size="sm" variant="ghost" onClick={() => discard(e)}><Trash2 className="w-4 h-4" /></Button>
              </>
            )}
          </div>
        ))}
      </section>

      {sent.length > 0 && (
        <section className="bg-white rounded-2xl shadow-soft p-4 space-y-2">
          <h2 className="font-semibold">Envoyés pendant cette session</h2>
          {sent.map((r) => (
            <div key={r.client_id} className="text-body-sm flex flex-wrap items-center gap-2" data-testid="sent-item">
              <CheckCircle2 className="w-4 h-4 text-validation-jade" />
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
