import { useCallback, useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { CheckCircle2, GitMerge, Users, WifiOff } from 'lucide-react';
import { api } from '../../services/api';
import { useConnectivityStore } from '../../stores/connectivity.store';
import { Button } from '../../components/ui/Button';
import { Avatar, FilterPills, PageHeader, StatusChip } from '../../components/ui/Display';

interface ChildRef { first_names: string; last_name: string; system_id: string | null; birth_datetime: string }
interface ParentRecord {
  id?: string; nin?: string | null; first_names?: string; last_name?: string; post_names?: string | null;
  birth_date?: string | null; phone?: string | null; profession?: string | null; civil_status?: string | null;
  address_avenue?: string | null; address_number?: string | null; address_quarter_village?: string | null;
  address_commune_sector?: string | null; address_city?: string | null; address_territory?: string | null;
  address_province?: string | null; created_at?: string; children?: ChildRef[];
}
interface Flag {
  id: string;
  kind: 'POSSIBLE_DUPLICATE' | 'NIN_LINK';
  role: 'father' | 'mother';
  raised_at: string;
  child: { first_names: string; last_name: string; system_id: string | null };
  parent: ParentRecord | null;
  candidate: ParentRecord | null;
  entered: ParentRecord | null;
}

const ROWS: [string, (p: ParentRecord) => string][] = [
  ['Prénom(s)', (p) => p.first_names ?? ''],
  ['Nom', (p) => p.last_name ?? ''],
  ['Post-nom', (p) => p.post_names ?? ''],
  ["N° d'identité", (p) => p.nin ?? ''],
  ['Date de naissance', (p) => p.birth_date ?? ''],
  ['Téléphone', (p) => p.phone ?? ''],
  ['Profession', (p) => p.profession ?? ''],
  ['Adresse', (p) => [p.address_avenue && `${p.address_avenue} ${p.address_number ?? ''}`.trim(), p.address_quarter_village,
                      p.address_commune_sector, p.address_city ?? p.address_territory, p.address_province].filter(Boolean).join(', ')],
];

function Comparison({ left, right, leftTitle, rightTitle }: {
  left: ParentRecord; right: ParentRecord; leftTitle: string; rightTitle: string;
}) {
  const children = (p: ParentRecord) => p.children?.length
    ? p.children.map((c) => `${c.first_names} ${c.last_name}${c.system_id ? ` (${c.system_id})` : ''}`).join(' · ')
    : '—';
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-body-sm">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-2 pr-3 w-36"></th>
            <th className="py-2 pr-3">{leftTitle}</th>
            <th className="py-2">{rightTitle}</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(([label, get]) => {
            const a = get(left), b = get(right);
            const differs = !!a && !!b && a.toLowerCase() !== b.toLowerCase();
            return (
              <tr key={label} className="border-t border-line">
                <td className="py-1.5 pr-3 text-muted">{label}</td>
                <td className={clsx('py-1.5 pr-3', differs && 'bg-warn-bg font-semibold')}>{a || '—'}</td>
                <td className={clsx('py-1.5', differs && 'bg-warn-bg font-semibold')}>{b || '—'}</td>
              </tr>
            );
          })}
          <tr className="border-t border-line">
            <td className="py-1.5 pr-3 text-muted">Enfants</td>
            <td className="py-1.5 pr-3">{children(left)}</td>
            <td className="py-1.5">{children(right)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

const STATUS_TEXT: Record<string, string> = {
  MERGED: 'Fiches fusionnées', NOT_DUPLICATE: 'Personnes différentes — signalement clos',
  LINK_CONFIRMED: 'Lien confirmé', LINK_UNDONE: 'Lien annulé — nouvelle fiche créée',
};

function FlagCard({ flag }: { flag: Flag }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [separating, setSeparating] = useState(false);
  const [nin, setNin] = useState('');
  const roleLabel = flag.role === 'father' ? 'père' : 'mère';

  const resolve = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post(`/parents/reviews/${flag.id}/resolve`, { action, ...extra });
      setDone(data.data.status);
    } catch (err: any) {
      setError(err?.response?.data?.error?.message ?? 'Action impossible — vérifiez la connexion');
    } finally {
      setBusy(false);
    }
  };

  const missing = !flag.parent || (flag.kind === 'POSSIBLE_DUPLICATE' && !flag.candidate);
  // Two different national ID numbers are two different people: merging is not offered.
  const ninsDiffer = !!flag.parent?.nin && !!flag.candidate?.nin && flag.parent.nin !== flag.candidate.nin;

  return (
    <article className="bg-white rounded-card shadow-card p-5 space-y-4" data-testid="review-card">
      <div className="flex items-start gap-3">
        <Avatar name={`${flag.child.first_names} ${flag.child.last_name}`} tone="danger" />
        <div className="min-w-0 flex-1 space-y-1">
        <StatusChip tone="danger">
          {flag.kind === 'POSSIBLE_DUPLICATE' ? 'Doublon possible' : "Relié par le numéro d'identité"}
        </StatusChip>
        <h3 className="text-headline-sm font-bold text-heading">
          {flag.child.first_names} {flag.child.last_name}{flag.child.system_id ? ` (${flag.child.system_id})` : ''} — {roleLabel}
        </h3>
        <p className="text-body-sm text-muted">
          {flag.kind === 'POSSIBLE_DUPLICATE'
            ? `Une nouvelle fiche a été créée pour le ${roleLabel} ; elle ressemble à une fiche existante (même nom et date de naissance).`
            : `Le numéro d'identité saisi existait déjà : l'enfant a été rattaché à cette fiche. Vérifiez que c'est bien la même personne.`}
          {' '}Signalé le {new Date(flag.raised_at).toLocaleString('fr-FR')}.
        </p>
        </div>
      </div>

      {missing ? (
        <p className="text-body-sm text-muted">Une des fiches n'existe plus. Choisissez « Personnes différentes » pour clore.</p>
      ) : flag.kind === 'POSSIBLE_DUPLICATE' ? (
        <Comparison left={flag.parent!} right={flag.candidate!} leftTitle="Nouvelle fiche" rightTitle="Fiche existante" />
      ) : (
        <Comparison left={flag.entered ?? {}} right={flag.parent!} leftTitle="Saisi sur l'appareil" rightTitle="Fiche reliée" />
      )}

      {error && <p className="text-body-sm text-danger-fg" role="alert">{error}</p>}
      {done && (
        <p className="flex items-center gap-2 text-body-md text-ok-fg" data-testid="review-done">
          <CheckCircle2 className="w-5 h-5" /> {STATUS_TEXT[done] ?? done}
        </p>
      )}

      {!done && flag.kind === 'POSSIBLE_DUPLICATE' && (
        <div className="flex flex-wrap gap-3">
          {ninsDiffer && (
            <p className="w-full text-body-sm text-muted">
              Les numéros d'identité sont différents : il s'agit de deux personnes distinctes.
            </p>
          )}
          {!missing && !ninsDiffer && (
            <Button size="sm" loading={busy} className="gap-1"
                    onClick={() => confirm('Fusionner : les enfants seront rattachés à la fiche existante, qui sera complétée, '
                      + 'et la nouvelle fiche sera supprimée. Continuer ?') && resolve('merge')}>
              <GitMerge className="w-4 h-4" /> Même personne — fusionner
            </Button>
          )}
          <Button size="sm" variant="secondary" loading={busy} className="gap-1" onClick={() => resolve('different')}>
            <Users className="w-4 h-4" /> Personnes différentes
          </Button>
        </div>
      )}

      {!done && flag.kind === 'NIN_LINK' && !separating && (
        <div className="flex flex-wrap gap-3">
          <Button size="sm" loading={busy} onClick={() => resolve('confirm')}>Lien correct</Button>
          <Button size="sm" variant="secondary" onClick={() => setSeparating(true)}>Lien erroné — séparer</Button>
        </div>
      )}
      {!done && flag.kind === 'NIN_LINK' && separating && (
        <div className="space-y-2">
          <p className="text-body-sm">
            Une nouvelle fiche sera créée avec les informations saisies, et l'enfant y sera rattaché.
            Indiquez le bon numéro d'identité s'il est connu (9 chiffres), sinon laissez vide.
          </p>
          <input value={nin} onChange={(e) => setNin(e.target.value)} inputMode="numeric" maxLength={9}
                 aria-label="Numéro d'identité corrigé" placeholder="Numéro d'identité (facultatif)"
                 className="w-full rounded-field border-[1.5px] border-line-strong bg-white px-4 py-3 text-body-md text-heading focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600 max-w-xs" />
          <div className="flex gap-3">
            <Button size="sm" variant="danger" loading={busy} onClick={() => resolve('undo', { nin: nin.trim() || null })}>
              Séparer
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSeparating(false)}>Annuler</Button>
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Parents flagged at sync as possible duplicates in this clinic. Doctors and nurses decide;
 * nothing is merged automatically.
 */
export function ParentReviewPage() {
  const offline = useConnectivityStore((s) => s.status === 'offline');
  const [flags, setFlags] = useState<Flag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | Flag['kind']>('all');

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/parents/reviews');
      setFlags(data.data);
      setError(null);
    } catch {
      setError('Impossible de charger les signalements — vérifiez la connexion.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="max-w-4xl mx-auto py-5 md:py-8 space-y-4">
      <PageHeader back title="Doublons possibles"
        description="Parents signalés lors de l'envoi des enregistrements de votre centre. Comparez les fiches (les différences sont surlignées) et décidez : rien n'est fusionné sans votre accord." />
      {flags && flags.length > 0 && (
        <FilterPills label="Filtrer les signalements" value={filter} onChange={setFilter} options={[
          { value: 'all', label: 'Tous', count: flags.length },
          { value: 'POSSIBLE_DUPLICATE', label: 'Doublon possible', count: flags.filter((f) => f.kind === 'POSSIBLE_DUPLICATE').length },
          { value: 'NIN_LINK', label: "Relié par le numéro d'identité", count: flags.filter((f) => f.kind === 'NIN_LINK').length },
        ]} />
      )}
      {offline && (
        <p className="flex items-center gap-2 bg-warn-bg border border-warn-line text-warn-fg rounded-field p-3 text-body-sm">
          <WifiOff className="w-4 h-4" /> La vérification nécessite une connexion au serveur.
        </p>
      )}
      {error && <p className="text-body-md text-danger-fg" role="alert">{error}</p>}
      {flags === null && !error && <p className="text-heading/80">Chargement…</p>}
      {flags?.length === 0 && (
        <p className="bg-white rounded-card shadow-card p-6 text-center text-muted">Aucun doublon à vérifier.</p>
      )}
      {/* Filtered-out cards are hidden, not removed, so a card keeps its result. */}
      {flags?.map((f) => (
        <div key={f.id} hidden={filter !== 'all' && f.kind !== filter}>
          <FlagCard flag={f} />
        </div>
      ))}
    </div>
  );
}
