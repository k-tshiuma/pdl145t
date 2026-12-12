import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { clsx } from 'clsx';
import { CheckCircle2, HelpCircle, Search, ShieldAlert } from 'lucide-react';
import { Footer } from '../../components/layout/Footer';
import { AuthLogos } from '../../components/layout/AuthShell';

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
    <div className="min-h-screen flex flex-col">
      <main className="flex-1 w-full max-w-xl mx-auto px-4 py-6 sm:py-10 space-y-4">
        <div className="bg-white rounded-[28px] shadow-card overflow-hidden">
          <header className="relative flex flex-col items-center text-center gap-3 px-5 pt-6 pb-5 bg-gradient-to-b from-accent-50 to-white">
            <AuthLogos />
            <div>
              <h1 className="text-headline-md font-bold text-heading">Vérification d'un acte de naissance</h1>
              <p className="text-body-sm text-muted">PDL-145T — République Démocratique du Congo</p>
            </div>
          </header>

          <div className="px-5 pb-6 space-y-4">
            {state.kind === 'loading' && <p className="text-center text-muted py-6">Vérification…</p>}

            {d && (
              <div className={clsx('rounded-tile p-5 flex flex-col items-center text-center gap-2 border-2',
                                   d.verdict === 'valid' ? 'bg-ok-bg border-ok-line' : 'bg-danger-bg border-danger-line')}
                   data-testid={`verdict-${d.verdict}`}>
                {d.verdict === 'valid'
                  ? <CheckCircle2 className="w-14 h-14 text-ok-fg" />
                  : <ShieldAlert className="w-14 h-14 text-danger-fg" />}
                <h2 className={clsx('text-headline-lg-mobile sm:text-headline-lg font-extrabold', d.verdict === 'valid' ? 'text-ok-fg' : 'text-danger-fg')}>
                  {d.verdict === 'valid' ? 'Acte authentique' : 'Acte annulé'}
                </h2>
                <p className={clsx('text-body-sm', d.verdict === 'valid' ? 'text-ok-fg' : 'text-danger-fg')}>
                  {d.verdict === 'valid'
                    ? 'Cet acte existe dans le registre. Vérifiez que les informations ci-dessous correspondent exactement au document papier.'
                    : "Cet acte a été annulé ou rejeté : il ne doit pas être accepté."}
                </p>
              </div>
            )}

            {d && (
              <dl className="bg-subtle rounded-tile divide-y divide-line px-4 text-body-md" data-testid="verify-details">
                <Fact label="Enfant"><span className="font-bold">{d.child.first_names} {d.child.last_name}{d.child.post_names ? ` ${d.child.post_names}` : ''}</span></Fact>
                <Fact label="Sexe">{GENDER[d.child.gender ?? ''] ?? '—'}</Fact>
                <Fact label="Date de naissance">{d.child.birth_date.split('-').reverse().join('/')}</Fact>
                <Fact label="Identifiant"><span className="font-id">{d.child.system_id ?? '—'}</span></Fact>
                <Fact label="N° de l'acte">{d.certificate.number ?? "En attente d'attribution"}</Fact>
                <Fact label="Centre de santé">
                  {d.clinic.name ?? '—'}{d.clinic.location ? <span className="block text-body-sm text-muted">{d.clinic.location}</span> : null}
                </Fact>
                <Fact label="Émis le">{d.certificate.issued_at ? new Date(d.certificate.issued_at).toLocaleDateString('fr-FR') : '—'}</Fact>
                <Fact label="Statut légal" testId="verify-legal-status">
                  {LEGAL[d.certificate.legal_status] ?? d.certificate.legal_status}
                  {d.certificate.validated_at ? ` le ${new Date(d.certificate.validated_at).toLocaleDateString('fr-FR')}` : ''}
                </Fact>
              </dl>
            )}

            {state.kind === 'not-found' && (
              <div className="rounded-tile p-5 flex flex-col items-center text-center gap-2 bg-danger-bg border-2 border-danger-line" data-testid="verdict-not-found">
                <HelpCircle className="w-14 h-14 text-danger-fg" />
                <h2 className="text-headline-lg-mobile sm:text-headline-lg font-extrabold text-danger-fg">Acte introuvable</h2>
                <p className="text-body-sm text-danger-fg">
                  Aucun acte ne correspond à ce code. Le document peut être falsifié, ou le code mal recopié :
                  vérifiez-le, ou adressez-vous au centre de santé indiqué sur l'acte.
                </p>
              </div>
            )}
            {state.kind === 'error' && <p className="text-body-md text-danger-fg text-center" role="alert">{state.message}</p>}

            <form className="space-y-3 pt-1"
                  onSubmit={(e) => { e.preventDefault(); if (code.trim()) navigate(`/verifier/${code.trim()}`); }}>
              <label className="block text-body-md font-bold text-heading" htmlFor="verify-code">Vérifier un autre acte</label>
              <p className="text-body-sm text-muted">
                Scannez le QR code de l'acte, ou recopiez le code qui suit « /verifier/ » en bas du document.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input id="verify-code" value={code} onChange={(e) => setCode(e.target.value)}
                       placeholder="ex : 3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90"
                       className="flex-1 min-w-0 min-h-[52px] rounded-pill border-[1.5px] border-line-strong bg-white px-5 text-body-sm font-id text-heading focus:outline-none focus:ring-2 focus:ring-accent-600/30 focus:border-accent-600" />
                <button type="submit"
                        className="inline-flex items-center justify-center gap-2 min-h-[52px] rounded-pill bg-accent-600 text-white font-semibold px-6 shadow-float hover:bg-accent-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2">
                  <Search className="w-4 h-4" /> Vérifier
                </button>
              </div>
            </form>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

function Fact({ label, testId, children }: { label: string; testId?: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[9rem_1fr] gap-0.5 sm:gap-3 py-2.5">
      <dt className="text-body-sm font-medium text-muted">{label}</dt>
      <dd className="text-heading" data-testid={testId}>{children}</dd>
    </div>
  );
}
