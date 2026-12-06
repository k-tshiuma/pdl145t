import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { clsx } from 'clsx';
import { CheckCircle2, HelpCircle, Search, ShieldAlert } from 'lucide-react';
import { Footer } from '../../components/layout/Footer';

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api';

interface Verification {
  verdict: 'valid' | 'revoked';
  certificate: { id: string; number: string | null; status: string; legal_status: string; issued_at: string | null;
                 validated_at?: string | null };
  child: { first_names: string; last_name: string; post_names: string | null; gender: string | null; birth_date: string; system_id: string | null };
  clinic: { name: string | null; location: string | null };
  checked_at: string;
}

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'found'; data: Verification }
  | { kind: 'not-found' } | { kind: 'error'; message: string };

const GENDER: Record<string, string> = { M: 'Masculin', F: 'Féminin', INDETERMINE: 'Indéterminé' };
const LEGAL: Record<string, string> = {
  PRE_REGISTRATION: "Pré-enregistrement — pas encore validé par l'officier d'état civil",
  SUBMITTED: "Transmis à l'officier d'état civil",
  LEGALLY_VALIDATED: "Validé par l'officier d'état civil",
  REFUSED: "Refusé par l'officier d'état civil — à régulariser auprès du centre de santé",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Public page opened by the QR code on a birth certificate (no sign-in). Shows whether the
 * certificate exists and is still valid, with the details to compare against the paper.
 */
export function VerifyPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [code, setCode] = useState(id ?? '');

  useEffect(() => {
    if (!id) { setState({ kind: 'idle' }); return; }
    if (!UUID.test(id)) { setState({ kind: 'not-found' }); return; }
    setState({ kind: 'loading' });
    fetch(`${BASE_URL}/public/certificates/${id}`)
      .then(async (r) => {
        if (r.status === 404) return setState({ kind: 'not-found' });
        const body = await r.json();
        if (!r.ok) return setState({ kind: 'error', message: body?.error?.message ?? 'Vérification impossible' });
        setState({ kind: 'found', data: body.data });
      })
      .catch(() => setState({ kind: 'error', message: 'Vérification impossible : pas de connexion au serveur.' }));
  }, [id]);

  const d = state.kind === 'found' ? state.data : null;

  return (
    <div className="min-h-screen bg-page-bg flex flex-col">
      <header className="bg-sovereign-navy py-5 flex flex-col items-center relative">
        <div className="absolute bottom-0 left-0 w-full h-1 flex">
          <div className="flex-1 bg-republican-crimson" /><div className="flex-1 bg-golden-yellow" /><div className="flex-1 bg-congo-azure" />
        </div>
        <img src="/logo.png" alt="Ministère de la Santé Publique" className="h-14 mb-3 bg-white rounded-md px-3 py-1 object-contain" />
        <h1 className="text-headline-md text-white font-bold">Vérification d'un acte de naissance</h1>
        <p className="text-blue-100 text-body-sm">PDL-145T — République Démocratique du Congo</p>
      </header>

      <main className="flex-1 w-full max-w-xl mx-auto px-4 py-8 space-y-5">
        {state.kind === 'loading' && <p className="text-center text-on-surface-variant">Vérification…</p>}

        {d && (
          <div className={clsx('rounded-2xl p-5 flex items-start gap-3', d.verdict === 'valid' ? 'bg-validation-jade/15' : 'bg-error-container')}
               data-testid={`verdict-${d.verdict}`}>
            {d.verdict === 'valid'
              ? <CheckCircle2 className="w-8 h-8 text-validation-jade shrink-0" />
              : <ShieldAlert className="w-8 h-8 text-error shrink-0" />}
            <div>
              <h2 className={clsx('text-headline-sm font-bold', d.verdict === 'valid' ? 'text-validation-jade' : 'text-error')}>
                {d.verdict === 'valid' ? 'Acte authentique' : 'Acte annulé'}
              </h2>
              <p className="text-body-sm">
                {d.verdict === 'valid'
                  ? 'Cet acte existe dans le registre. Vérifiez que les informations ci-dessous correspondent exactement au document papier.'
                  : "Cet acte a été annulé ou rejeté : il ne doit pas être accepté."}
              </p>
            </div>
          </div>
        )}

        {d && (
          <dl className="bg-white rounded-2xl shadow-soft p-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body-md" data-testid="verify-details">
            <dt className="text-on-surface-variant">Enfant</dt>
            <dd className="font-semibold">{d.child.first_names} {d.child.last_name}{d.child.post_names ? ` ${d.child.post_names}` : ''}</dd>
            <dt className="text-on-surface-variant">Sexe</dt><dd>{GENDER[d.child.gender ?? ''] ?? '—'}</dd>
            <dt className="text-on-surface-variant">Date de naissance</dt><dd>{d.child.birth_date.split('-').reverse().join('/')}</dd>
            <dt className="text-on-surface-variant">Identifiant</dt><dd className="font-id">{d.child.system_id ?? '—'}</dd>
            <dt className="text-on-surface-variant">N° de l'acte</dt><dd>{d.certificate.number ?? "En attente d'attribution"}</dd>
            <dt className="text-on-surface-variant">Centre de santé</dt>
            <dd>{d.clinic.name ?? '—'}{d.clinic.location ? <span className="block text-body-sm text-on-surface-variant">{d.clinic.location}</span> : null}</dd>
            <dt className="text-on-surface-variant">Émis le</dt><dd>{d.certificate.issued_at ? new Date(d.certificate.issued_at).toLocaleDateString('fr-FR') : '—'}</dd>
            <dt className="text-on-surface-variant">Statut légal</dt>
            <dd data-testid="verify-legal-status">
              {LEGAL[d.certificate.legal_status] ?? d.certificate.legal_status}
              {d.certificate.validated_at ? ` le ${new Date(d.certificate.validated_at).toLocaleDateString('fr-FR')}` : ''}
            </dd>
          </dl>
        )}

        {state.kind === 'not-found' && (
          <div className="bg-white rounded-2xl shadow-soft p-5 flex items-start gap-3" data-testid="verdict-not-found">
            <HelpCircle className="w-8 h-8 text-error shrink-0" />
            <div>
              <h2 className="text-headline-sm font-bold text-error">Acte introuvable</h2>
              <p className="text-body-sm">
                Aucun acte ne correspond à ce code. Le document peut être falsifié, ou le code mal recopié :
                vérifiez-le, ou adressez-vous au centre de santé indiqué sur l'acte.
              </p>
            </div>
          </div>
        )}
        {state.kind === 'error' && <p className="text-body-md text-error text-center" role="alert">{state.message}</p>}

        <form className="bg-white rounded-2xl shadow-soft p-5 space-y-3"
              onSubmit={(e) => { e.preventDefault(); if (code.trim()) navigate(`/verifier/${code.trim()}`); }}>
          <label className="block text-label-lg" htmlFor="verify-code">Vérifier un autre acte</label>
          <p className="text-body-sm text-on-surface-variant">
            Scannez le QR code de l'acte, ou recopiez le code qui suit « /verifier/ » en bas du document.
          </p>
          <div className="flex gap-2">
            <input id="verify-code" value={code} onChange={(e) => setCode(e.target.value)}
                   placeholder="ex : 3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90"
                   className="flex-1 border border-outline-variant rounded-lg px-3 py-2 text-body-md font-id" />
            <button type="submit" className="flex items-center gap-1 bg-sovereign-navy text-white rounded-lg px-4 py-2">
              <Search className="w-4 h-4" /> Vérifier
            </button>
          </div>
        </form>
      </main>
      <Footer />
    </div>
  );
}
