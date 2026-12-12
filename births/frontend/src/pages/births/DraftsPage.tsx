import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Download, WifiOff, XCircle } from 'lucide-react';
import { api } from '../../services/api';
import { useConnectivityStore } from '../../stores/connectivity.store';
import { Button } from '../../components/ui/Button';
import { Avatar, FilterPills, PageHeader, StatusChip } from '../../components/ui/Display';

interface Person { first_names?: string; last_name?: string; nin?: string | null; birth_date?: string | null; unknown?: boolean; reason?: string | null }

interface Draft {
  id: string;
  created_at: string;
  recorded_at: string | null;
  registered_by: { name: string; category: string };
  child: { first_names: string; last_name: string; post_names: string | null; gender: string | null;
           birth_datetime: string; birth_place: string | null; birth_type: string; birth_order: number };
  mother: Person | null;
  father: Person | null;
  clinical: Record<string, unknown> | null;
  vaccines: Record<string, unknown> | null;
  warnings: { type: string; role?: string }[];
}

type Outcome = { kind: 'confirmed'; systemId: string } | { kind: 'rejected' };

const GENDER: Record<string, string> = { M: 'Masculin', F: 'Féminin', INDETERMINE: 'Indéterminé' };
const BIRTH_TYPE: Record<string, string> = { SINGLE: 'Unique', TWIN: 'Jumeaux', TRIPLET: 'Triplés', OTHER: 'Autre' };
const CARE: [string, string][] = [
  ['hepatitis_b_administered', 'Hépatite B'], ['bcg_administered', 'BCG'],
  ['vitamin_k_administered', 'Vitamine K'], ['ophthalmic_administered', 'Pommade ophtalmique'],
];

const when = (v: string | null) => (v ? new Date(v).toLocaleString('fr-FR') : '—');
const person = (p: Person | null, role: 'Père' | 'Mère') => {
  if (!p) return `${role} : non renseigné`;
  if (p.unknown) return `${role} inconnu${role === 'Mère' ? 'e' : ''}${p.reason ? ` — ${p.reason}` : ''}`;
  return `${role} : ${p.first_names} ${p.last_name}${p.nin ? ` · N° ${p.nin}` : ''}${p.birth_date ? ` · né(e) le ${p.birth_date}` : ''}`;
};

function DraftCard({ draft, onDone }: { draft: Draft; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const c = draft.child;
  const care = CARE.filter(([k]) => draft.vaccines?.[k] !== undefined)
    .map(([k, label]) => `${label} ${draft.vaccines![k] ? '✓' : '✗'}`);
  const exam = draft.clinical ?? {};

  const act = async (fn: () => Promise<Outcome>) => {
    setBusy(true);
    setError(null);
    try {
      setOutcome(await fn());
      onDone();
    } catch (err: any) {
      setError(err?.response?.data?.error?.message ?? 'Action impossible — vérifiez la connexion');
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => act(async () => {
    const { data } = await api.post(`/births/${draft.id}/draft/confirm`);
    return { kind: 'confirmed', systemId: data.data.child_system_id };
  });
  const reject = () => act(async () => {
    await api.post(`/births/${draft.id}/draft/reject`, { reason });
    return { kind: 'rejected' };
  });

  const downloadPdf = async () => {
    try {
      const response = await api.get(`/births/${draft.id}/certificate/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.download = `acte_naissance_${draft.id}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("L'acte est en cours de génération, réessayez dans un instant.");
    }
  };

  return (
    <article className="bg-white rounded-card shadow-card p-5 space-y-3" data-testid="draft-card">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <Avatar name={`${c.first_names} ${c.last_name}`} tone="warn" />
          <div className="min-w-0">
          <h3 className="text-headline-sm font-bold text-heading">
            {c.first_names} {c.last_name}{c.post_names ? ` ${c.post_names}` : ''}
          </h3>
          <p className="text-body-sm text-muted">
            {GENDER[c.gender ?? ''] ?? 'Sexe non renseigné'} · né(e) le {when(c.birth_datetime)}
            {c.birth_place ? ` · ${c.birth_place}` : ''} · {BIRTH_TYPE[c.birth_type] ?? c.birth_type}
            {c.birth_order > 1 ? ` (n° ${c.birth_order})` : ''}
          </p>
          </div>
        </div>
        <div className="text-body-sm text-muted sm:text-right space-y-1.5 sm:max-w-[40%] sm:shrink-0 pl-14 sm:pl-0">
          <StatusChip tone="warn">En attente de confirmation</StatusChip>
          <p>Saisi par {draft.registered_by.name || '—'}<br />le {when(draft.recorded_at ?? draft.created_at)}</p>
        </div>
      </div>

      <div className="text-body-sm space-y-1">
        <p>{person(draft.mother, 'Mère')}</p>
        <p>{person(draft.father, 'Père')}</p>
        {(exam.apgar_1min !== undefined || exam.apgar_5min !== undefined || exam.blood_group !== undefined) && (
          <p>
            Apgar {String(exam.apgar_1min ?? '—')} / {String(exam.apgar_5min ?? '—')}
            {exam.blood_group ? ` · groupe ${String(exam.blood_group)}${exam.blood_rhesus ? ` ${String(exam.blood_rhesus)}` : ''}` : ''}
          </p>
        )}
        {care.length > 0 && <p>{care.join(' · ')}</p>}
      </div>

      {draft.warnings.length > 0 && (
        <div className="flex items-start gap-2 bg-warn-bg border border-warn-line text-warn-fg rounded-field p-3 text-body-sm">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            {draft.warnings.map((w) => w.type === 'parent_linked_by_nin'
              ? `${w.role === 'father' ? 'Le père' : 'La mère'} a été relié(e) à une fiche existante (même numéro d'identité).`
              : `${w.role === 'father' ? 'Le père' : 'La mère'} ressemble à une fiche existante (même nom et date de naissance).`).join(' ')}
            {' '}Vérifiez avant de confirmer.
          </span>
        </div>
      )}

      {error && <p className="text-body-sm text-danger-fg" role="alert">{error}</p>}

      {outcome?.kind === 'confirmed' && (
        <div className="flex flex-wrap items-center gap-3 bg-ok-bg text-ok-fg rounded-field p-3" data-testid="draft-confirmed">
          <CheckCircle2 className="w-5 h-5 text-ok-fg" />
          <span className="flex-1 text-body-md">Confirmé — <strong className="font-id">{outcome.systemId}</strong></span>
          <Button size="sm" variant="secondary" className="gap-1" onClick={downloadPdf}>
            <Download className="w-4 h-4" /> Acte (PDF)
          </Button>
        </div>
      )}
      {outcome?.kind === 'rejected' && (
        <p className="flex items-center gap-2 text-body-md text-muted" data-testid="draft-rejected">
          <XCircle className="w-5 h-5" /> Rejeté
        </p>
      )}

      {!outcome && !rejecting && (
        <div className="flex flex-wrap gap-3 pt-1">
          <Button size="sm" loading={busy} onClick={confirm} className="gap-1">
            <ClipboardCheck className="w-4 h-4" /> Confirmer et délivrer l'acte
          </Button>
          <Button size="sm" variant="danger-outline" onClick={() => setRejecting(true)}>Rejeter</Button>
        </div>
      )}
      {!outcome && rejecting && (
        <div className="space-y-2 pt-1">
          <label className="block text-body-sm font-semibold text-heading" htmlFor={`reason-${draft.id}`}>Raison du rejet</label>
          <textarea id={`reason-${draft.id}`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                    className="w-full rounded-field border-[1.5px] border-line-strong bg-white px-4 py-3 text-body-md text-heading focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600"
                    placeholder="ex : doublon, erreur de saisie, naissance non survenue dans ce centre" />
          <div className="flex gap-3">
            <Button size="sm" variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={reject}>
              Confirmer le rejet
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>Annuler</Button>
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Maids' registrations waiting for a doctor or nurse of the clinic (decision 0001).
 * Confirming issues the system ID and the certificate; rejecting needs a reason.
 */
export function DraftsPage() {
  const offline = useConnectivityStore((s) => s.status === 'offline');
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'flagged'>('all');

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/births/drafts');
      setDrafts(data.data);
      setError(null);
    } catch {
      setError('Impossible de charger les brouillons — vérifiez la connexion.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="max-w-3xl mx-auto py-5 md:py-8 space-y-4">
      <PageHeader back title="Brouillons à confirmer"
        description="Enregistrements saisis par les aides-soignant·es de votre centre. Vérifiez-les, puis confirmez pour délivrer l'identifiant et l'acte, ou rejetez-les en indiquant la raison." />
      {drafts && drafts.length > 0 && (
        <FilterPills label="Filtrer les brouillons" value={filter} onChange={setFilter} options={[
          { value: 'all', label: 'Tous', count: drafts.length },
          { value: 'flagged', label: 'Avec alerte', count: drafts.filter((d) => d.warnings.length > 0).length },
        ]} />
      )}
      {offline && (
        <p className="flex items-center gap-2 bg-warn-bg border border-warn-line text-warn-fg rounded-field p-3 text-body-sm">
          <WifiOff className="w-4 h-4" /> La confirmation nécessite une connexion au serveur.
        </p>
      )}
      {error && <p className="text-body-md text-danger-fg" role="alert">{error}</p>}
      {drafts === null && !error && <p className="text-heading/80">Chargement…</p>}
      {drafts?.length === 0 && (
        <p className="bg-white rounded-card shadow-card p-6 text-center text-muted">Aucun brouillon en attente.</p>
      )}
      {/* Cards stay after an action (to show the result); the list reloads on the next visit. */}
      {/* Filtered-out cards are hidden, not removed, so a card keeps its result. */}
      {drafts?.map((d) => (
        <div key={d.id} hidden={filter === 'flagged' && d.warnings.length === 0}>
          <DraftCard draft={d} onDone={() => undefined} />
        </div>
      ))}
    </div>
  );
}
