import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../../services/api';
import { useConnectivityStore } from '../../stores/connectivity.store';
import { Button } from '../../components/ui/Button';
import { Card, Notice } from '../../components/ui/Card';
import { Avatar, EmptyState, FilterPills, PageHeader, StatusChip } from '../../components/ui/Display';
import { PeriodPicker, Period, periodLabel, periodParams, readPeriod } from '../../components/ui/PeriodPicker';
import { RecordDetails, DetailTarget } from './RecordDetails';
import { ActState, GENDER, actChip, fullName, moment, wallTime } from './labels';

type Kind = 'births' | 'parents' | 'certificates' | 'drafts';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'births', label: 'Naissances' },
  { value: 'parents', label: 'Parents enregistrés' },
  { value: 'certificates', label: 'Actes générés' },
  { value: 'drafts', label: 'En attente' },
];
const DESCRIPTION: Record<Kind, string> = {
  births: 'Enfants nés dans votre centre pendant la période, par date de naissance.',
  parents: 'Pères et mères des enfants nés dans votre centre pendant la période.',
  certificates: "Actes de naissance des enfants nés pendant la période, avec le médecin ou l'infirmier qui les a délivrés.",
  drafts: 'Enregistrements saisis par les aides-soignant·es, en attente de confirmation par un médecin ou un infirmier.',
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;
interface Page { kind: Kind; period: { from: string; to: string }; page: number; pageSize: number; total: number; rows: Row[] }

interface Column { header: string; cell: (r: Row) => React.ReactNode; className?: string }

const childCell = (r: Row) => (
  <div className="flex items-center gap-3 min-w-0">
    <Avatar name={fullName(r)} />
    <div className="min-w-0">
      <p className="font-bold text-heading truncate">{fullName(r)}</p>
      {r.system_id && <p className="text-body-sm font-id text-muted truncate">{r.system_id}</p>}
    </div>
  </div>
);
const chipCell = (r: Row) => {
  const c = actChip(r.act_state as ActState, r.birth_status);
  return <StatusChip tone={c.tone}>{c.label}</StatusChip>;
};

const COLUMNS: Record<Kind, Column[]> = {
  births: [
    { header: 'Enfant', cell: childCell },
    { header: 'Date de naissance', cell: (r) => wallTime(r.birth_datetime) },
    { header: 'Sexe', cell: (r) => GENDER[r.gender ?? ''] ?? '—' },
    { header: 'Mère', cell: (r) => r.mother ?? 'Inconnue' },
    { header: 'Statut', cell: chipCell },
    { header: 'Enregistré par', cell: (r) => r.registered_by ?? '—' },
  ],
  parents: [
    { header: 'Parent', cell: (r) => (
      <div className="flex items-center gap-3 min-w-0">
        <Avatar name={fullName(r)} />
        <p className="font-bold text-heading truncate">{fullName(r)}</p>
      </div>) },
    { header: 'Rôle', cell: (r) => (r.roles as string[]).map((x) => (x === 'FATHER' ? 'Père' : 'Mère')).join(', ') },
    { header: "N° d'identité", cell: (r) => (r.nin ? <span className="font-id">{r.nin}</span> : '—') },
    { header: 'Téléphone', cell: (r) => r.phone ?? '—' },
    { header: 'Naissances', cell: (r) => r.births },
    { header: 'Dernière naissance', cell: (r) => wallTime(r.last_birth) },
  ],
  certificates: [
    { header: 'Enfant', cell: childCell },
    { header: "N° de l'acte", cell: (r) => r.certificate_number ?? "En attente d'attribution" },
    { header: 'Statut', cell: chipCell },
    { header: 'Délivré par', cell: (r) => (
      <div><p className="font-semibold text-heading">{r.issued_by ?? '—'}</p><p className="text-body-sm text-muted">{moment(r.issued_at)}</p></div>) },
    { header: "Validé par l'officier", cell: (r) => (r.validated_by
      ? <div><p className="font-semibold text-heading">{r.validated_by}</p><p className="text-body-sm text-muted">{moment(r.validated_at)}</p></div>
      : '—') },
  ],
  drafts: [
    { header: 'Enfant', cell: childCell },
    { header: 'Date de naissance', cell: (r) => wallTime(r.birth_datetime) },
    { header: 'Mère', cell: (r) => r.mother ?? 'Inconnue' },
    { header: 'Saisi par', cell: (r) => r.registered_by ?? '—' },
    { header: 'Saisi le', cell: (r) => moment(r.registered_at) },
  ],
};

/**
 * The clinic's records behind a dashboard figure: births, parents, certificates or drafts over
 * a period (by date of birth), 10 rows per page, each with its details.
 */
export function RecordsPage() {
  const navigate = useNavigate();
  const { kind: rawKind } = useParams();
  const kind: Kind = (KINDS.find((k) => k.value === rawKind)?.value ?? 'births');
  const [params, setParams] = useSearchParams();
  const period = readPeriod(params);
  const pageNo = Math.max(1, Number(params.get('page')) || 1);
  const offline = useConnectivityStore((s) => s.status === 'offline');

  // Rows are kept with their list, so a list never renders another list's rows with its columns.
  const [loaded, setLoaded] = useState<Page | null>(null);
  const data = loaded?.kind === kind ? loaded : null;
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<DetailTarget | null>(null);

  const query = periodParams(period);
  const queryString = query.toString();
  useEffect(() => {
    let alive = true;
    setError(null);
    api.get(`/records/${kind}?${queryString}&page=${pageNo}`)
      .then((r) => alive && setLoaded({ ...r.data.data, kind }))
      .catch((err) => alive && setError(err?.response?.data?.error?.details?.from?.[0]
        ?? 'Impossible de charger la liste — vérifiez la connexion.'));
    return () => { alive = false; };
  }, [kind, queryString, pageNo]);

  const setPeriod = (p: Period) => setParams(periodParams(p), { replace: true });
  const goPage = (n: number) => { const q = periodParams(period); q.set('page', String(n)); setParams(q); };
  const closeDetails = useCallback(() => setDetails(null), []);

  const columns = COLUMNS[kind];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const open = (r: Row) => setDetails(kind === 'parents' ? { type: 'parent', id: r.id } : { type: 'birth', id: r.birth_id });
  const label = KINDS.find((k) => k.value === kind)!.label;

  return (
    <div className="max-w-6xl mx-auto py-5 md:py-8 space-y-4">
      <PageHeader back title={label} description={DESCRIPTION[kind]} />

      <FilterPills label="Liste" value={kind} options={KINDS}
                   onChange={(k) => navigate(`/records/${k}?${queryString}`)} />
      <PeriodPicker value={period} onChange={setPeriod} idPrefix="records-period" />

      {offline && <Notice tone="warn">Les listes nécessitent une connexion au serveur.</Notice>}
      {error && <Notice tone="danger" role="alert">{error}</Notice>}

      {data && (
        <p className="text-body-md text-heading/80" data-testid="records-summary">
          <strong className="text-heading">{data.total}</strong> résultat{data.total !== 1 ? 's' : ''} · par date de naissance, {periodLabel(data.period)}
        </p>
      )}
      {!data && !error && <p className="text-heading/80">Chargement…</p>}
      {data?.total === 0 && <EmptyState>Aucun résultat pour cette période.</EmptyState>}

      {data && data.rows.length > 0 && (
        <Card className="overflow-hidden">
          {/* Table from md up */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-body-sm" data-testid="records-table">
              <thead>
                <tr className="text-left text-muted border-b border-line">
                  {columns.map((c) => <th key={c.header} scope="col" className="px-4 py-3 font-semibold">{c.header}</th>)}
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Détails</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.rows.map((r) => (
                  <tr key={r.id ?? r.certificate_id ?? r.birth_id} className="hover:bg-subtle/60" data-testid="records-row">
                    {columns.map((c) => <td key={c.header} className="px-4 py-3 align-middle text-heading">{c.cell(r)}</td>)}
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => open(r)}>Détails</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards on phones */}
          <ul className="md:hidden divide-y divide-line">
            {data.rows.map((r) => (
              <li key={r.id ?? r.certificate_id ?? r.birth_id} className="p-4 space-y-2">
                {columns[0].cell(r)}
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body-sm">
                  {columns.slice(1).map((c) => (
                    <div key={c.header} className="contents">
                      <dt className="text-muted">{c.header}</dt>
                      <dd className="text-heading min-w-0">{c.cell(r)}</dd>
                    </div>
                  ))}
                </dl>
                <Button size="sm" variant="secondary" fullWidth onClick={() => open(r)}>Détails</Button>
              </li>
            ))}
          </ul>

          {/* Pagination: 10 rows per page */}
          <nav aria-label="Pagination" className="flex items-center justify-between gap-3 px-4 py-3 border-t border-line">
            <Button size="sm" variant="secondary" className="gap-1" disabled={pageNo <= 1} onClick={() => goPage(pageNo - 1)}>
              <ChevronLeft className="w-4 h-4" /> Précédent
            </Button>
            <span className="text-body-sm text-heading" data-testid="records-page">Page {Math.min(data.page, pages)} sur {pages}</span>
            <Button size="sm" variant="secondary" className="gap-1" disabled={pageNo >= pages} onClick={() => goPage(pageNo + 1)}>
              Suivant <ChevronRight className="w-4 h-4" />
            </Button>
          </nav>
        </Card>
      )}

      {details && <RecordDetails target={details} onClose={closeDetails} />}
    </div>
  );
}
