import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, Send, WifiOff, XCircle } from 'lucide-react';
import { api } from '../../services/api';
import { useConnectivityStore } from '../../stores/connectivity.store';
import { Button } from '../../components/ui/Button';
import { Avatar, FilterPills, PageHeader, StatusChip } from '../../components/ui/Display';

interface Parent {
  id: string; first_names: string; last_name: string; post_names: string | null;
  nin: string | null; birth_date: string | null; other_children: number;
}
interface Child {
  first_names: string; last_name: string; post_names: string | null; birth_datetime: string;
  birth_place: string | null; gender: string | null; birth_type: string; birth_order: number;
}
interface RefusedAct {
  id: string; birth_id: string; system_id: string | null; reason: string;
  refused_by: string | null; refused_at: string | null;
  child: Child; mother: Parent | null; father: Parent | null;
  mother_unknown: boolean; father_unknown: boolean;
}

type Outcome = { kind: 'resubmitted' } | { kind: 'cancelled' };
type Fields = Record<string, string>;

const when = (v: string | null) => (v ? new Date(v).toLocaleString('fr-FR') : '—');
const input = 'w-full rounded-field border-[1.5px] border-line-strong bg-white px-4 py-3 text-body-md text-heading focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600';

const childFields = (c: Child): Fields => ({
  first_names: c.first_names ?? '', last_name: c.last_name ?? '', post_names: c.post_names ?? '',
  birth_datetime: String(c.birth_datetime ?? '').slice(0, 16), birth_place: c.birth_place ?? '',
  gender: c.gender ?? '', birth_type: c.birth_type ?? 'SINGLE', birth_order: String(c.birth_order ?? 1),
});
const parentFields = (p: Parent): Fields => ({
  first_names: p.first_names ?? '', last_name: p.last_name ?? '', post_names: p.post_names ?? '',
  nin: p.nin ?? '', birth_date: p.birth_date ?? '',
});

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-label-lg text-muted">{label}</span>
      {children}
    </label>
  );
}

function ParentForm({ title, parent, values, onChange }: {
  title: string; parent: Parent; values: Fields; onChange: (k: string, v: string) => void;
}) {
  const bind = (k: string) => ({ value: values[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(k, e.target.value) });
  return (
    <fieldset className="space-y-3">
      <legend className="text-label-lg font-bold text-heading">{title}</legend>
      {parent.other_children > 0 && (
        <p className="flex items-start gap-2 text-body-sm bg-warn-bg border border-warn-line text-warn-fg rounded-field p-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          Cette fiche concerne aussi {parent.other_children} autre(s) enfant(s) : la correction s'appliquera à tous.
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Field label="Prénom(s)"><input className={input} {...bind('first_names')} /></Field>
        <Field label="Nom"><input className={input} {...bind('last_name')} /></Field>
        <Field label="Post-nom"><input className={input} {...bind('post_names')} /></Field>
        <Field label="NIN (9 chiffres)"><input className={input} inputMode="numeric" {...bind('nin')} /></Field>
        <Field label="Date de naissance"><input className={input} type="date" {...bind('birth_date')} /></Field>
      </div>
    </fieldset>
  );
}

function RefusedCard({ act }: { act: RefusedAct }) {
  const [child, setChild] = useState<Fields>(() => childFields(act.child));
  const [mother, setMother] = useState<Fields | null>(() => (act.mother ? parentFields(act.mother) : null));
  const [father, setFather] = useState<Fields | null>(() => (act.father ? parentFields(act.father) : null));
  const [mode, setMode] = useState<'view' | 'edit' | 'cancel'>('view');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const resubmit = () => run(async () => {
    await api.post(`/certificates/${act.id}/resubmit`, {
      child: { ...child, birth_order: Number(child.birth_order) },
      ...(mother ? { mother } : {}),
      ...(father ? { father } : {}),
    });
    return { kind: 'resubmitted' };
  });
  const cancel = () => run(async () => {
    await api.post(`/certificates/${act.id}/cancel`, { reason });
    return { kind: 'cancelled' };
  });
  const bind = (k: string) => ({
    value: child[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setChild({ ...child, [k]: e.target.value }),
  });

  return (
    <article className="bg-white rounded-card shadow-card p-5 space-y-4" data-testid="refused-card">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <Avatar name={`${c.first_names} ${c.last_name}`} tone="danger" />
          <div className="min-w-0">
          <h3 className="text-headline-sm font-bold text-heading">
            {c.first_names} {c.last_name}{c.post_names ? ` ${c.post_names}` : ''}
          </h3>
          <p className="text-body-sm font-id">{act.system_id ?? '—'}</p>
          </div>
        </div>
        <div className="text-body-sm text-muted sm:text-right space-y-1.5 sm:max-w-[40%] sm:shrink-0 pl-14 sm:pl-0">
          <StatusChip tone="danger">Refusé</StatusChip>
          <p>Refusé par {act.refused_by || "l'officier d'état civil"}<br />le {when(act.refused_at)}</p>
        </div>
      </div>

      <div className="flex items-start gap-2 bg-danger-bg border border-danger-line text-danger-fg rounded-field p-3 text-body-md" data-testid="refusal-reason">
        <XCircle className="w-5 h-5 mt-0.5 shrink-0 text-danger-fg" />
        <span><strong>Motif du refus :</strong> {act.reason}</span>
      </div>

      {error && <p className="text-body-sm text-danger-fg" role="alert">{error}</p>}

      {outcome?.kind === 'resubmitted' && (
        <p className="flex items-center gap-2 bg-ok-bg text-ok-fg rounded-field p-3 text-body-md" data-testid="refused-resubmitted">
          <CheckCircle2 className="w-5 h-5 text-ok-fg" /> Corrigé et renvoyé à l'officier d'état civil
        </p>
      )}
      {outcome?.kind === 'cancelled' && (
        <p className="flex items-center gap-2 text-body-md text-muted" data-testid="refused-cancelled">
          <Ban className="w-5 h-5" /> Acte annulé
        </p>
      )}

      {!outcome && mode === 'view' && (
        <div className="flex flex-wrap gap-3">
          <Button size="sm" onClick={() => setMode('edit')} className="gap-1">Corriger</Button>
          <Button size="sm" variant="danger-outline" onClick={() => setMode('cancel')}>Annuler l'acte</Button>
        </div>
      )}

      {!outcome && mode === 'edit' && (
        <div className="space-y-5">
          <fieldset className="space-y-3">
            <legend className="text-label-lg font-bold text-heading">Enfant</legend>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Prénom(s)"><input className={input} {...bind('first_names')} /></Field>
              <Field label="Nom"><input className={input} {...bind('last_name')} /></Field>
              <Field label="Post-nom"><input className={input} {...bind('post_names')} /></Field>
              <Field label="Date et heure de naissance"><input className={input} type="datetime-local" {...bind('birth_datetime')} /></Field>
              <Field label="Lieu de naissance"><input className={input} {...bind('birth_place')} /></Field>
              <Field label="Sexe">
                <select className={input} {...bind('gender')}>
                  <option value="">Non renseigné</option>
                  <option value="M">Masculin</option>
                  <option value="F">Féminin</option>
                  <option value="INDETERMINE">Indéterminé</option>
                </select>
              </Field>
              <Field label="Type de naissance">
                <select className={input} {...bind('birth_type')}>
                  <option value="SINGLE">Unique</option>
                  <option value="TWIN">Jumeaux</option>
                  <option value="TRIPLET">Triplés</option>
                  <option value="OTHER">Autre</option>
                </select>
              </Field>
              <Field label="Rang de naissance"><input className={input} type="number" min={1} {...bind('birth_order')} /></Field>
            </div>
          </fieldset>
          {act.mother && mother && (
            <ParentForm title="Mère" parent={act.mother} values={mother} onChange={(k, v) => setMother({ ...mother, [k]: v })} />
          )}
          {act.mother_unknown && <p className="text-body-sm text-muted">Mère inconnue.</p>}
          {act.father && father && (
            <ParentForm title="Père" parent={act.father} values={father} onChange={(k, v) => setFather({ ...father, [k]: v })} />
          )}
          {act.father_unknown && <p className="text-body-sm text-muted">Père inconnu.</p>}
          <p className="text-body-sm text-muted">
            Pour changer la filiation (parent inconnu, autre personne), annulez l'acte et enregistrez à nouveau la naissance.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button size="sm" loading={busy} onClick={resubmit} className="gap-1">
              <Send className="w-4 h-4" /> Renvoyer à l'officier d'état civil
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('view')}>Fermer</Button>
          </div>
        </div>
      )}

      {!outcome && mode === 'cancel' && (
        <div className="space-y-2">
          <label className="block text-body-sm font-semibold text-heading" htmlFor={`cancel-${act.id}`}>Raison de l'annulation</label>
          <textarea id={`cancel-${act.id}`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                    className="w-full rounded-field border-[1.5px] border-line-strong bg-white px-4 py-3 text-body-md text-heading focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600"
                    placeholder="ex : naissance enregistrée deux fois, enregistrée par erreur" />
          <div className="flex gap-3">
            <Button size="sm" variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={cancel}>
              Confirmer l'annulation
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('view')}>Retour</Button>
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Acts the civil registrar refused, back at the clinic: correct the details and send them
 * back, or cancel the act. Doctors and nurses.
 */
export function RefusedPage() {
  const offline = useConnectivityStore((s) => s.status === 'offline');
  const [acts, setActs] = useState<RefusedAct[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/certificates/refused');
      setActs(data.data);
      setError(null);
    } catch {
      setError('Impossible de charger les actes refusés — vérifiez la connexion.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="max-w-3xl mx-auto py-5 md:py-8 space-y-4">
      <PageHeader back title="Actes refusés"
        description="Actes de votre centre refusés par l'officier d'état civil. Corrigez-les selon le motif indiqué puis renvoyez-les, ou annulez ceux enregistrés par erreur." />
      {acts && acts.length > 0 && (
        <FilterPills label="Actes refusés" value="all" onChange={() => undefined} options={[
          { value: 'all', label: 'Tous', count: acts.length },
        ]} />
      )}
      {offline && (
        <p className="flex items-center gap-2 bg-warn-bg border border-warn-line text-warn-fg rounded-field p-3 text-body-sm">
          <WifiOff className="w-4 h-4" /> La correction nécessite une connexion au serveur.
        </p>
      )}
      {error && <p className="text-body-md text-danger-fg" role="alert">{error}</p>}
      {acts === null && !error && <p className="text-heading/80">Chargement…</p>}
      {acts?.length === 0 && (
        <p className="bg-white rounded-card shadow-card p-6 text-center text-muted">Aucun acte refusé.</p>
      )}
      {acts?.map((a) => <RefusedCard key={a.id} act={a} />)}
    </div>
  );
}
