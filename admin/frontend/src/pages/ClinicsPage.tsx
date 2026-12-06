import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { areaLabel, useGeo, usePaged } from '../services/hooks';
import { canEdit, useMe } from '../stores/auth.store';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Card, ErrorBanner, Modal, PageHeader, Pagination, StatusBadge, Table } from '../components/ui/kit';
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
    // Empty: the province's zone. A clinic moved elsewhere with its zone untouched takes the
    // new province's zone too.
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
          <Input label="Code" placeholder="ex: CS-KIN-002" {...register('code')} />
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
          <p className="md:col-span-2 text-sm text-on-surface-variant -mt-2">
            Heure utilisée pour les dates d'enregistrement et d'émission des actes. Par défaut celle de la
            province ; à changer seulement pour un centre qui suit l'heure de la zone voisine.
          </p>
        </div>
        <div className="flex justify-end gap-3 pt-2">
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

  return (
    <>
      <PageHeader title="Centres de santé"
                  subtitle={me?.national ? 'Tous les centres du pays' : 'Centres de votre zone de compétence'}
                  action={editable && <Button onClick={() => setEditing('new')}><Plus className="w-4 h-4 mr-1 inline" /> Nouveau centre</Button>} />
      <Card>
        <div className="grid md:grid-cols-3 gap-3 mb-4">
          <Input label="Rechercher" placeholder="Nom ou code" value={filters.q}
                 onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })} />
          <Select label="Province" placeholder="Toutes" value={filters.province_id}
                  options={provinces.map((p) => ({ value: p.id, label: p.name }))}
                  onChange={(e) => setFilters({ ...filters, province_id: e.target.value, page: 1 })} />
          <Select label="Statut" placeholder="Tous" value={filters.status}
                  options={[{ value: 'ACTIVE', label: 'Actif' }, { value: 'INACTIVE', label: 'Inactif' }]}
                  onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })} />
        </div>
        <ErrorBanner message={error ?? actionError} />
        <Table head={['Centre', 'Territoire / ville', 'Province', 'Personnel', 'Statut', '']} empty={result?.data.length === 0}>
          {result?.data.map((c) => (
            <tr key={c.id} className="border-b border-outline-variant/50 last:border-0">
              <td className="py-3 pr-4"><p className="font-semibold text-ink">{c.name}</p><p className="text-on-surface-variant">{c.code}</p></td>
              <td className="py-3 pr-4">{c.area_name}{c.area_kind === 'CITY' && ' (ville)'}</td>
              <td className="py-3 pr-4">{c.province_name}<p className="text-on-surface-variant">{c.timezone === 'Africa/Kinshasa' ? 'UTC+1' : 'UTC+2'}</p></td>
              <td className="py-3 pr-4">{c.staff_count}</td>
              <td className="py-3 pr-4"><StatusBadge status={c.status} /></td>
              <td className="py-3 text-right whitespace-nowrap">
                {editable && <>
                  <button title="Modifier" className="p-2 hover:bg-gray-100 rounded" onClick={() => setEditing(c)}><Pencil className="w-4 h-4" /></button>
                  <button title={c.status === 'ACTIVE' ? 'Désactiver' : 'Activer'} className="p-2 hover:bg-gray-100 rounded"
                          onClick={() => act(() => api.post(`/admin/clinics/${c.id}/${c.status === 'ACTIVE' ? 'deactivate' : 'activate'}`))}>
                    <Power className="w-4 h-4" />
                  </button>
                </>}
                {me?.role === 'SUPER_ADMIN' && (
                  <button title="Supprimer" className="p-2 hover:bg-red-50 text-error rounded"
                          onClick={() => confirm(`Supprimer définitivement « ${c.name} » ?`) && act(() => api.delete(`/admin/clinics/${c.id}`))}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </Table>
        {result && <Pagination page={result.page} totalPages={result.totalPages} total={result.total}
                               onChange={(page) => setFilters({ ...filters, page })} />}
      </Card>
      {editing && <ClinicEditor clinic={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
                                onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}
