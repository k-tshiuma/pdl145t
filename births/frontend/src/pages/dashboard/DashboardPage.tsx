import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../../stores/auth.store';
import { useOfflineStore } from '../../offline/sync';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Avatar, StatusChip, ValueCard } from '../../components/ui/Display';
import { Tile } from '../../components/ui/Tile';
import { PeriodPicker, Period, periodLabel, periodParams, readPeriod } from '../../components/ui/PeriodPicker';
import { Baby, Users, FileText, BarChart3, Plus, ClipboardCheck, UserCheck, XCircle, CloudUpload, Search, ChevronRight } from 'lucide-react';
import api from '../../services/api';

interface Named { first_names?: string; last_name?: string }
interface Activity { key: string; name: string; at: string | null; label: string; tone: 'warn' | 'ok' | 'danger' | 'neutral'; to: string }

const fullName = (c?: Named | null) => `${c?.first_names ?? ''} ${c?.last_name ?? ''}`.trim() || '—';
const when = (v: string | null) => (v ? new Date(v).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');

/**
 * Tableau de bord principal — point d'entrée après connexion.
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const waiting = useOfflineStore((s) => s.pending + s.rejected);
  const sessionResults = useOfflineStore((s) => s.results);

  // The period (by date of birth) is kept in the address, so going back keeps it.
  const [params, setParams] = useSearchParams();
  const period = readPeriod(params);
  const query = periodParams(period).toString();
  const setPeriod = (p: Period) => setParams(periodParams(p), { replace: true });

  const [stats, setStats] = useState({
    period: undefined as { from: string; to: string } | undefined,
    birthsThisMonth: null as number | null,
    parentsRegistered: null as number | null,
    certificatesGenerated: null as number | null,
    certificatesDraft: null as number | null
  });

  useEffect(() => {
    async function fetchStats() {
      try {
        const response = await api.get(`/dashboard/stats?${query}`);
        if (response.data?.success) {
          setStats(response.data.data);
        }
      } catch (error) {
        console.error('Erreur lors de la récupération des statistiques', error);
      }
    }
    fetchStats();
  }, [query]);

  const canCreate = user?.roleName === 'DOCTOR' ||
                    user?.roleName === 'NURSE' ||
                    user?.roleName === 'MAID';

  const formatStat = (val: number | null) => val !== null ? val.toString() : '—';

  // Doctors and nurses confirm the drafts that maids register (decision 0001).
  const canConfirm = user?.roleName === 'DOCTOR' || user?.roleName === 'NURSE';
  const [drafts, setDrafts] = useState<any[] | null>(null);
  const [reviews, setReviews] = useState<any[] | null>(null);
  const [refused, setRefused] = useState<any[] | null>(null);
  useEffect(() => {
    if (!canConfirm) return;
    api.get('/births/drafts').then((r) => setDrafts(r.data.data)).catch(() => setDrafts(null));
    api.get('/parents/reviews').then((r) => setReviews(r.data.data)).catch(() => setReviews(null));
    api.get('/certificates/refused').then((r) => setRefused(r.data.data)).catch(() => setRefused(null));
  }, [canConfirm]);

  // Recent activity, from what is already loaded: the queues above and this session's sends.
  const activity: Activity[] = [
    ...(drafts ?? []).map((d) => ({ key: `d-${d.id}`, name: fullName(d.child), at: d.recorded_at ?? d.created_at,
      label: 'En attente de confirmation', tone: 'warn' as const, to: '/births/drafts' })),
    ...(reviews ?? []).map((f) => ({ key: `r-${f.id}`, name: fullName(f.child), at: f.raised_at,
      label: f.kind === 'POSSIBLE_DUPLICATE' ? 'Doublon possible' : "Relié par le numéro d'identité", tone: 'danger' as const, to: '/parents/reviews' })),
    ...(refused ?? []).map((a) => ({ key: `x-${a.id}`, name: fullName(a.child), at: a.refused_at,
      label: 'Refusé', tone: 'danger' as const, to: '/births/refused' })),
    ...Object.values(sessionResults).filter((r) => r.status !== 'rejected').map((r) => ({
      key: `s-${r.client_id}`, name: r.summary?.child || '—', at: null,
      label: r.status === 'created' ? 'Validé' : r.status === 'saved_as_draft' ? 'En attente de confirmation' : 'Déjà reçu',
      tone: (r.status === 'created' ? 'ok' : 'neutral') as Activity['tone'], to: '/sync' })),
  ].sort((a, b) => (b.at ?? '9').localeCompare(a.at ?? '9')).slice(0, 6);

  const displayName = user?.firstName && user?.lastName ? `${user.firstName} ${user.lastName}` : user?.username ?? '';

  return (
    <div className="py-5 md:py-8 space-y-5 max-w-6xl mx-auto w-full">
      {/* Header */}
      <Card className="p-3 pr-4 sm:p-4 flex items-center gap-3">
        <Avatar name={displayName} size="lg" />
        <div className="flex-1 min-w-0">
          <h2 className="text-headline-sm sm:text-headline-md font-bold text-heading">
            Tableau De Bord
          </h2>
          <p className="text-body-sm text-muted truncate">
            Bienvenue, {displayName}
          </p>
          <p className="text-label-md text-accent-700 uppercase mt-0.5">{user?.roleName.replace(/_/g, ' ')}</p>
        </div>
        <Link to="/sync" aria-label="Synchronisation"
              className="relative flex items-center justify-center w-12 h-12 rounded-full bg-subtle text-heading hover:bg-accent-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2">
          <CloudUpload className="w-5 h-5" />
          {waiting > 0 && (
            <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 min-w-[1.25rem] h-5 rounded-full bg-warn-fg text-white text-[0.7rem] font-bold flex items-center justify-center px-1 ring-2 ring-white">
              {waiting}
            </span>
          )}
        </Link>
      </Card>

      {/* Catégories */}
      {canCreate && (
        <Card className="p-3 sm:p-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <Tile
              primary
              icon={<Plus />}
              label="Nouvel enregistrement de naissance"
              onClick={() => navigate('/births/new')}
              className="col-span-2 sm:col-span-1"
            />
            {canConfirm && (
              <Tile
                icon={<ClipboardCheck />}
                label="Brouillons à confirmer"
                count={drafts ? drafts.length : null}
                onClick={() => navigate('/births/drafts')}
                data-testid="drafts-link"
              />
            )}
            {canConfirm && (
              <Tile
                icon={<UserCheck />}
                label="Doublons possibles"
                count={reviews ? reviews.length : null}
                onClick={() => navigate('/parents/reviews')}
                data-testid="reviews-link"
              />
            )}
            {canConfirm && (
              <Tile
                icon={<XCircle />}
                label="Actes refusés par l'état civil"
                count={refused ? refused.length : null}
                onClick={() => navigate('/births/refused')}
                data-testid="refused-link"
              />
            )}
            <Tile
              icon={<CloudUpload />}
              label="Synchronisation"
              count={waiting}
              onClick={() => navigate('/sync')}
            />
          </div>
        </Card>
      )}

      {/* Cartes statistiques rapides — each opens its list for the same period */}
      <section aria-label="Chiffres du centre" className="space-y-3">
        <div className="flex flex-col gap-1">
          <PeriodPicker value={period} onChange={setPeriod} idPrefix="dashboard-period" />
          <p className="text-body-sm text-heading/80" data-testid="period-label">
            Par date de naissance, {periodLabel(stats.period)}
          </p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <ValueCard icon={<Baby />} label={period.period === 'month' ? 'Naissances ce mois' : 'Naissances'}
                     value={formatStat(stats.birthsThisMonth)} to={`/records/births?${query}`} data-testid="kpi-births" />
          <ValueCard icon={<Users />} label="Parents enregistrés" value={formatStat(stats.parentsRegistered)}
                     to={`/records/parents?${query}`} />
          <ValueCard icon={<FileText />} label="Actes générés" value={formatStat(stats.certificatesGenerated)}
                     to={`/records/certificates?${query}`} />
          <ValueCard icon={<BarChart3 />} label="En attente" value={formatStat(stats.certificatesDraft)}
                     to={`/records/drafts?${query}`} />
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-5 items-start">
        {/* Raccourcis (Recherches) */}
        <div className="space-y-4">
          <SearchCard
            title="Rechercher un parent"
            description="Par numéro d'identité, nom ou prénom"
            onSearch={(q) => navigate(`/parents?search=${encodeURIComponent(q)}`)}
          />
          <SearchCard
            title="Dossiers en cours"
            description="Par numéro d'identité, nom ou prénom"
            onSearch={(q) => navigate(`/births?search=${encodeURIComponent(q)}`)}
          />
        </div>

        {/* Activité récente */}
        <Card as="section" className="p-4 sm:p-5">
          <h3 className="text-headline-sm font-bold text-heading mb-2">Activité récente</h3>
          {activity.length === 0 ? (
            <p className="text-body-sm text-muted py-4">Aucune activité récente.</p>
          ) : (
            <ul className="divide-y divide-line">
              {activity.map((a) => (
                <li key={a.key}>
                  <Link to={a.to}
                        className="flex items-center gap-3 py-3 -mx-2 px-2 rounded-2xl hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600">
                    <Avatar name={a.name} tone={a.tone === 'ok' ? 'ok' : a.tone === 'danger' ? 'danger' : a.tone === 'warn' ? 'warn' : 'neutral'} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-body-md font-semibold text-heading truncate">{a.name}</span>
                      {a.at && <span className="block text-body-sm text-muted">{when(a.at)}</span>}
                      {/* On phones the chip goes under the name, so the name keeps its width. */}
                      <StatusChip tone={a.tone} className="mt-1 sm:hidden">{a.label}</StatusChip>
                    </span>
                    <StatusChip tone={a.tone} className="hidden sm:inline-flex">{a.label}</StatusChip>
                    <ChevronRight className="w-4 h-4 text-muted shrink-0 hidden sm:block" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function SearchCard({ title, description, onSearch }: {
  title: string;
  description: string;
  onSearch: (query: string) => void;
}) {
  const [query, setQuery] = useState('');

  const handleSearch = () => {
    if (query.trim()) {
      onSearch(query.trim());
    }
  };

  return (
    <Card className="p-4 sm:p-5 space-y-3">
      <div>
        <h3 className="text-headline-sm text-heading font-bold">{title}</h3>
        <p className="text-body-sm text-muted mt-0.5">{description}</p>
      </div>
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            aria-label={title}
            className="w-full min-h-[52px] rounded-pill border-[1.5px] border-line-strong bg-white pl-12 pr-5 text-body-md text-heading focus:outline-none focus:border-accent-600 focus:ring-2 focus:ring-accent-600/30"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          />
        </div>
        <Button onClick={handleSearch} className="px-8 shrink-0">
          Rechercher
        </Button>
      </div>
    </Card>
  );
}
