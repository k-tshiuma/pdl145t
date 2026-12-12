import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, Download, Scale, WifiOff, XCircle } from 'lucide-react';
import { api } from '../../services/api';
import { useConnectivityStore } from '../../stores/connectivity.store';
import { Button } from '../../components/ui/Button';
import { Avatar, FilterPills, PageHeader, StatusChip } from '../../components/ui/Display';

interface Person { first_names?: string; last_name?: string; nin?: string | null; birth_date?: string | null; unknown?: boolean; reason?: string | null }

interface PendingAct {
  id: string;
  birth_id: string;
  issued_at: string | null;
  history: string | null;
  system_id: string | null;
  clinic: string;
  issued_by: { name: string; category: string };
  child: { first_names: string; last_name: string; post_names: string | null; gender: string | null;
           birth_datetime: string; birth_place: string | null; birth_type: string; birth_order: number };
  mother: Person | null;
  father: Person | null;
}

type Outcome = { kind: 'validated'; number: string } | { kind: 'refused' };

const GENDER: Record<string, string> = { M: 'Masculin', F: 'Féminin', INDETERMINE: 'Indéterminé' };
const BIRTH_TYPE: Record<string, string> = { SINGLE: 'Unique', TWIN: 'Jumeaux', TRIPLET: 'Triplés', OTHER: 'Autre' };

const when = (v: string | null) => (v ? new Date(v).toLocaleString('fr-FR') : '—');
const person = (p: Person | null, role: 'Père' | 'Mère') => {
  if (!p) return `${role} : non renseigné`;
  if (p.unknown) return `${role} inconnu${role === 'Mère' ? 'e' : ''}${p.reason ? ` — ${p.reason}` : ''}`;
  return `${role} : ${p.first_names} ${p.last_name}${p.nin ? ` · N° ${p.nin}` : ''}${p.birth_date ? ` · né(e) le ${p.birth_date}` : ''}`;
};

function ActCard({ act }: { act: PendingAct }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const c = act.child;

  const run = async (fn: () => Promise<Outcome>) => {
    setBusy(true);
    setError(null);
    try {
      setOutcome(await fn());
    } catch (err: any) {
      setError(err?.response?.data?.error?.message ?? 'Action impossible — vérifiez la connexion');
    } finally {
      setBusy(false);
    }
  };

  const validate = () => run(async () => {
    const { data } = await api.post(`/registry/${act.id}/validate`);
    return { kind: 'validated', number: data.data.certificate_number };
  });
  const refuse = () => run(async () => {
    await api.post(`/registry/${act.id}/refuse`, { reason });
    return { kind: 'refused' };
  });

  const downloadPdf = async () => {
    try {
      const response = await api.get(`/registry/${act.id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.download = `acte_naissance_${act.id}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Téléchargement impossible — réessayez dans un instant.");
    }
  };

  return (
    <article className="bg-white rounded-card shadow-card p-5 space-y-3" data-testid="registry-card">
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
          <p className="text-body-sm font-id">{act.system_id ?? '—'}</p>
          </div>
        </div>
        <div className="text-body-sm text-muted sm:text-right space-y-1.5 sm:max-w-[40%] sm:shrink-0 pl-14 sm:pl-0">
          {outcome?.kind === 'validated'
            ? <StatusChip tone="ok">Validé</StatusChip>
            : outcome?.kind === 'refused'
              ? <StatusChip tone="danger">Refusé</StatusChip>
              : <StatusChip tone="warn">Pré-enregistrement</StatusChip>}
          <p>{act.clinic}<br />Pré-enregistré par {act.issued_by.name || '—'}<br />le {when(act.issued_at)}</p>
        </div>
      </div>

      {act.history && (
        <p className="bg-warn-bg border border-warn-line text-warn-fg rounded-field p-3 text-body-sm whitespace-pre-line" data-testid="registry-history">
          <strong>Renvoyé après correction par le centre.</strong>{'\n'}{act.history}
        </p>
      )}

      <div className="text-body-sm space-y-1">
        <p>{person(act.mother, 'Mère')}</p>
        <p>{person(act.father, 'Père')}</p>
      </div>

      {error && <p className="text-body-sm text-danger-fg" role="alert">{error}</p>}

      {outcome?.kind === 'validated' && (
        <div className="flex flex-wrap items-center gap-3 bg-ok-bg text-ok-fg rounded-field p-3" data-testid="registry-validated">
          <CheckCircle2 className="w-5 h-5 text-ok-fg" />
          <span className="flex-1 text-body-md">Validé — acte N° <strong className="font-id">{outcome.number}</strong></span>
          <Button size="sm" variant="secondary" className="gap-1" onClick={downloadPdf}>
            <Download className="w-4 h-4" /> Acte validé (PDF)
          </Button>
        </div>
      )}
      {outcome?.kind === 'refused' && (
        <p className="flex items-center gap-2 text-body-md text-muted" data-testid="registry-refused">
          <XCircle className="w-5 h-5" /> Refusé — le centre de santé devra régulariser
        </p>
      )}

      {!outcome && !refusing && (
        <div className="flex flex-wrap gap-3 pt-1">
          <Button size="sm" loading={busy} onClick={validate} className="gap-1">
            <Scale className="w-4 h-4" /> Valider l'acte
          </Button>
          <Button size="sm" variant="ghost" onClick={downloadPdf}>Voir le pré-enregistrement (PDF)</Button>
          <Button size="sm" variant="danger-outline" onClick={() => setRefusing(true)}>Refuser</Button>
        </div>
      )}
      {!outcome && refusing && (
        <div className="space-y-2 pt-1">
          <label className="block text-body-sm font-semibold text-heading" htmlFor={`reason-${act.id}`}>Raison du refus</label>
          <textarea id={`reason-${act.id}`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                    className="w-full rounded-field border-[1.5px] border-line-strong bg-white px-4 py-3 text-body-md text-heading focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600"
                    placeholder="ex : filiation à vérifier, pièces manquantes, déclaration hors délai" />
          <div className="flex gap-3">
            <Button size="sm" variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={refuse}>
              Confirmer le refus
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRefusing(false)}>Annuler</Button>
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Civil registrar's page (decision 0001, section 3): the pre-registrations of the clinics in
 * their territory or city. Validating assigns the act number and reissues the certificate;
 * refusing needs a reason.
 */
export function RegistryPage() {
  const offline = useConnectivityStore((s) => s.status === 'offline');
  const [acts, setActs] = useState<PendingAct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'returned'>('all');
  const [day, setDay] = useState('');
  // Local calendar day of the pre-registration, to compare with the date field.
  const dayOf = (v: string | null) => {
    if (!v) return '';
    const d = new Date(v);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const visible = (a: PendingAct) => (filter === 'all' || !!a.history) && (!day || dayOf(a.issued_at) === day);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/registry/pending');
      setActs(data.data);
      setError(null);
    } catch {
      setError('Impossible de charger les actes — vérifiez la connexion.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="max-w-3xl mx-auto py-5 md:py-8 space-y-4">
      <PageHeader title="Actes à valider"
        description="Pré-enregistrements des centres de santé de votre ressort. Vérifiez chaque acte, puis validez-le pour lui attribuer son numéro d'acte de l'état civil, ou refusez-le en indiquant la raison." />
      {acts && acts.length > 0 && (
        <div className="space-y-3">
          <FilterPills label="Filtrer les actes" value={filter} onChange={setFilter} options={[
            { value: 'all', label: 'Tous', count: acts.length },
            { value: 'returned', label: 'Renvoyés après correction', count: acts.filter((a) => a.history).length },
          ]} />
          <div className="relative max-w-sm">
            <CalendarDays className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted pointer-events-none" aria-hidden="true" />
            <label htmlFor="registry-day" className="sr-only">Date de pré-enregistrement</label>
            <input id="registry-day" type="date" value={day} onChange={(e) => setDay(e.target.value)}
                   className="w-full min-h-[52px] rounded-pill border-[1.5px] border-line-strong bg-white pl-12 pr-5 text-body-md text-heading focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600" />
          </div>
        </div>
      )}
      {offline && (
        <p className="flex items-center gap-2 bg-warn-bg border border-warn-line text-warn-fg rounded-field p-3 text-body-sm">
          <WifiOff className="w-4 h-4" /> La validation nécessite une connexion au serveur.
        </p>
      )}
      {error && <p className="text-body-md text-danger-fg" role="alert">{error}</p>}
      {acts === null && !error && <p className="text-heading/80">Chargement…</p>}
      {acts?.length === 0 && (
        <p className="bg-white rounded-card shadow-card p-6 text-center text-muted">Aucun acte en attente de validation.</p>
      )}
      {/* Cards stay after an action (to show the result); the list reloads on the next visit. */}
      {acts?.map((a) => (
        <div key={a.id} hidden={!visible(a)}>
          <ActCard act={a} />
        </div>
      ))}
    </div>
  );
}
