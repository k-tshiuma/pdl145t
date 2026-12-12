import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Building2, CheckCircle2, MapPin, Pencil, Plus, Power, RotateCcw, Trash2, Users } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { areaLabel, useGeo, usePaged } from '../services/hooks';
import { canEdit, useMe } from '../stores/auth.store';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Badge, Card, ErrorBanner, Modal, PageHeader, Pagination, StatCard, StatusBadge, Table } from '../components/ui/kit';
import type { Clinic } from '../types';

interface ClinicForm {
  name: string; code: string; province_id: string; area_id: string; address: string;
  phone: string; email: string; director_name: string; timezone: string;
}

const TIME_ZONES = [
  { value: 'Africa/Kinshasa', label: 'Heure de Kinshasa (UTC+1)' },
  { value: 'Africa/Lubumbashi', label: 'Heure de Lubumbashi (UTC+2)' },
];

function ClinicEditor({ clinic, onClose, onSaved }: { clinic: Clinic | null; onClose: () => void; onSaved: () => void }) {
  const { provinces, areas } = useGeo();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, watch, formState: { errors, isSubmitting } } = useForm<ClinicForm>({
    defaultValues: clinic ? {
      name: clinic.name, code: clinic.code ?? '', province_id: clinic.province_id, area_id: clinic.area_id,
      address: clinic.address ?? '', phone: clinic.phone ?? '', email: clinic.email ?? '', director_name: clinic.director_name ?? '',
      timezone: clinic.timezone,
    } : { timezone: '' },
  });
  const provinceId = watch('province_id');

  const onSubmit = async ({ province_id: _, timezone, ...rest }: ClinicForm) => {
    setError(null);
    const moved = clinic && rest.area_id !== clinic.area_id && timezone === clinic.timezone;
    const values = { ...rest, timezone: moved ? null : timezone || null };
    try {
      if (clinic) await api.patch(`/admin/clinics/${clinic.id}`, values);
      else await api.post('/admin/clinics', values);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal title={clinic ? 'Modifier le centre' : 'Nouveau centre de santé'} onClose={onClose} wide>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <ErrorBanner message={error} />
        <div className="grid md:grid-cols-2 gap-4">
          <Input label="Nom du centre" required error={errors.name && 'Nom requis (2 caractères minimum)'}
                 {...register('name', { required: true, minLength: 2 })} />
          <Input label="Code" placeholder="ex: CS-KIN-002" isIdField {...register('code')} />
          <Select label="Province" required placeholder="Choisir une province"
                  options={provinces.map((p) => ({ value: p.id, label: p.name }))}
                  error={errors.province_id && 'Province requise'} {...register('province_id', { required: true })} />
          <Select label="Territoire ou ville" required placeholder="Choisir un territoire ou une ville"
                  disabled={!provinceId}
                  options={areas.filter((a) => a.province_id === provinceId).map((a) => ({ value: a.id, label: areaLabel(a) }))}
                  error={errors.area_id && 'Territoire ou ville requis'} {...register('area_id', { required: true })} />
          <Input label="Adresse" {...register('address')} />
          <Input label="Téléphone" {...register('phone')} />
          <Input label="E-mail" type="email" {...register('email')} />
          <Input label="Directeur / directrice" {...register('director_name')} />
          <Select label="Fuseau horaire" placeholder="Selon la province" options={TIME_ZONES}
                  {...register('timezone')} />
          <p className="md:col-span-2 text-[12px] text-[#5A647A] -mt-1 leading-relaxed">
            Heure utilisée pour les dates d'enregistrement et d'émission des actes. Par défaut celle de la
            province ; à changer seulement pour un centre qui suit l'heure de la zone voisine.
          </p>
        </div>
        <div className="flex justify-end gap-2.5 pt-3 border-t border-[#ECEEF8]">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" loading={isSubmitting}>{clinic ? 'Enregistrer' : 'Créer le centre'}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function ClinicsPage() {
  const me = useMe();
  const { provinces } = useGeo();
  const [filters, setFilters] = useState({ q: '', province_id: '', status: '', page: 1 });
  const { result, error, reload } = usePaged<Clinic>('/admin/clinics', filters);
  const [editing, setEditing] = useState<Clinic | null | 'new'>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const editable = canEdit(me);

  const act = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try { await fn(); reload(); } catch (err) { setActionError(errorMessage(err)); }
  };

  const pageRows = result?.data ?? [];
  const activeOnPage = pageRows.filter((c) => c.status === 'ACTIVE').length;
  const staffOnPage = pageRows.reduce((sum, c) => sum + (c.staff_count ?? 0), 0);
  const maxStaff = Math.max(1, ...pageRows.map((c) => c.staff_count ?? 0));
  const hasFilters = Boolean(filters.q || filters.province_id || filters.status);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Centres de santé"
        subtitle={me?.national ? 'Tous les centres du pays' : 'Centres de votre zone de compétence'}
        action={
          editable && (
            <Button onClick={() => setEditing('new')}>
              <Plus className="w-4 h-4" /> Nouveau centre
            </Button>
          )
        }
      />

      {/* Executive KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <StatCard
          label="Centres répertoriés"
          value={result?.total ?? 0}
          hint={hasFilters ? 'Résultats filtrés' : 'Dans votre périmètre'}
          icon={<Building2 className="w-4 h-4" />}
          accent="#06485A"
        />
        <StatCard
          label="Actifs (page)"
          value={`${activeOnPage} / ${pageRows.length}`}
          hint="Statut opérationnel"
          icon={<CheckCircle2 className="w-4 h-4" />}
          accent="#0879B9"
        />
        <StatCard
          label="Personnel affecté (page)"
          value={staffOnPage}
          hint="Agents rattachés aux centres affichés"
          icon={<Users className="w-4 h-4" />}
          accent="#9566A8"
        />
        <StatCard
          label="Provinces couvertes"
          value={provinces.length}
          hint="Découpage territorial PDL-145T"
          icon={<MapPin className="w-4 h-4" />}
          accent="#4A1D6B"
        />
      </div>

      <Card>
        {/* Filter Bar */}
        <div className="bg-[#F5F6FC] border border-[#E4E7F4] rounded-lg p-3.5 mb-4">
          <div className="grid md:grid-cols-3 gap-3">
            <Input
              label="Rechercher"
              placeholder="Nom ou code"
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })}
            />
            <Select
              label="Province"
              placeholder="Toutes"
              value={filters.province_id}
              options={provinces.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(e) => setFilters({ ...filters, province_id: e.target.value, page: 1 })}
            />
            <Select
              label="Statut"
              placeholder="Tous"
              value={filters.status}
              options={[{ value: 'ACTIVE', label: 'Actif' }, { value: 'INACTIVE', label: 'Inactif' }]}
              onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}
            />
          </div>
          {hasFilters && (
            <div className="mt-2.5 flex justify-end">
              <button
                type="button"
                onClick={() => setFilters({ q: '', province_id: '', status: '', page: 1 })}
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0879B9] hover:text-[#06485A] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Réinitialiser les filtres
              </button>
            </div>
          )}
        </div>

        <ErrorBanner message={error ?? actionError} />

        <Table head={['Centre', 'Territoire / ville', 'Province', 'Personnel', 'Statut', '']} empty={result?.data.length === 0}>
          {result?.data.map((c) => {
            const barPct = c.staff_count > 0 ? Math.max(8, Math.round((c.staff_count / maxStaff) * 100)) : 0;
            return (
              <tr key={c.id} className="hover:bg-[#F5F6FC] transition-colors">
                <td className="py-2.5 px-3.5">
                  <p className="font-semibold text-[#1B2432]">{c.name}</p>
                  {c.code && <p className="text-[11.5px] font-id text-[#5A647A]">{c.code}</p>}
                </td>
                <td className="py-2.5 px-3.5">
                  <span className="text-[#1B2432]">{c.area_name}</span>
                  {c.area_kind === 'CITY' && (
                    <span className="ml-1.5"><Badge tone="purple">Ville</Badge></span>
                  )}
                </td>
                <td className="py-2.5 px-3.5">
                  <p className="text-[#1B2432]">{c.province_name}</p>
                  <p className="text-[11px] text-[#5A647A]">{c.timezone === 'Africa/Kinshasa' ? 'UTC+1' : 'UTC+2'}</p>
                </td>
                <td className="py-2.5 px-3.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#1B2432] tabular-nums w-7">{c.staff_count}</span>
                    <div className="w-16 h-2 bg-[#EEF0FA] rounded-sm overflow-hidden hidden sm:block">
                      <div className="h-full bg-[#939ED8] rounded-sm" style={{ width: `${barPct}%` }} />
                    </div>
                  </div>
                </td>
                <td className="py-2.5 px-3.5"><StatusBadge status={c.status} /></td>
                <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                  {editable && (
                    <>
                      <button
                        title="Modifier"
                        className="p-1.5 text-[#06485A] hover:bg-[#E9EAF7] rounded-md transition-colors cursor-pointer"
                        onClick={() => setEditing(c)}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        title={c.status === 'ACTIVE' ? 'Désactiver' : 'Activer'}
                        className="p-1.5 text-[#0879B9] hover:bg-[#E9EAF7] rounded-md transition-colors cursor-pointer ml-0.5"
                        onClick={() => act(() => api.post(`/admin/clinics/${c.id}/${c.status === 'ACTIVE' ? 'deactivate' : 'activate'}`))}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                    </>
                  )}
                  {me?.role === 'SUPER_ADMIN' && (
                    <button
                      title="Supprimer"
                      className="p-1.5 text-[#DC2626] hover:bg-[#FEF2F2] rounded-md transition-colors cursor-pointer ml-0.5"
                      onClick={() => confirm(`Supprimer définitivement « ${c.name} » ?`) && act(() => api.delete(`/admin/clinics/${c.id}`))}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
        {result && (
          <Pagination
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
            onChange={(page) => setFilters({ ...filters, page })}
          />
        )}
      </Card>

      {editing && (
        <ClinicEditor
          clinic={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </div>
  );
}
