import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { KeyRound, Plus, Power, ShieldCheck, Trash2, Unlock } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { areaLabel, useGeo, usePaged } from '../services/hooks';
import { useMe } from '../stores/auth.store';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Badge, Card, ErrorBanner, formatDate, Modal, OneTimePassword, PageHeader, Pagination, StatusBadge, Table } from '../components/ui/kit';
import { ROLE_LABELS, type Admin, type AdminRole } from '../types';

const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }));

interface ScopeForm { role: AdminRole; scope_level: '' | 'province' | 'area'; scope_province_id: string; scope_area_id: string }

/** Role plus, for an ADMIN, an optional province or territory/city limiting what they manage. */
function ScopeFields({ form }: { form: ReturnType<typeof useForm<any>> }) {
  const { provinces, areas } = useGeo();
  const role = form.watch('role');
  const level = form.watch('scope_level');
  return (
    <>
      <Select label="Rôle" required options={ROLE_OPTIONS} {...form.register('role', { required: true })} />
      {role === 'ADMIN' && (
        <Select label="Zone de compétence" options={[{ value: '', label: 'Nationale' }, { value: 'province', label: 'Une province' },
                                                     { value: 'area', label: 'Un territoire ou une ville' }]}
                {...form.register('scope_level')} />
      )}
      {role === 'ADMIN' && level === 'province' && (
        <Select label="Province" required placeholder="Choisir" options={provinces.map((p) => ({ value: p.id, label: p.name }))}
                {...form.register('scope_province_id', { required: true })} />
      )}
      {role === 'ADMIN' && level === 'area' && (
        <Select label="Territoire ou ville" required placeholder="Choisir" options={areas.map((a) => ({ value: a.id, label: areaLabel(a) }))}
                {...form.register('scope_area_id', { required: true })} />
      )}
    </>
  );
}

function scopeBody(v: ScopeForm) {
  return {
    role: v.role,
    scope_province_id: v.role === 'ADMIN' && v.scope_level === 'province' ? v.scope_province_id : null,
    scope_area_id: v.role === 'ADMIN' && v.scope_level === 'area' ? v.scope_area_id : null,
  };
}

function scopeText(a: Admin) {
  if (a.role !== 'ADMIN') return '—';
  return a.scope_province_name ?? a.scope_area_name ?? 'Nationale';
}

interface AdminForm extends ScopeForm {
  first_name: string; last_name: string; post_name: string; national_id: string; service_number: string;
  username: string; email: string; phone: string; address: string;
}

function CreateAdmin({ onClose, onCreated }: { onClose: () => void; onCreated: (u: string, pw: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm<AdminForm>({ defaultValues: { role: 'ADMIN', scope_level: '' } });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = form;

  const onSubmit = async ({ scope_level: _l, scope_province_id: _p, scope_area_id: _a, role: _r, ...profile }: AdminForm) => {
    setError(null);
    try {
      const { data } = await api.post('/admin/admins', { ...profile, ...scopeBody(form.getValues()) });
      onCreated(profile.username, data.oneTimePassword);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal title="Nouvel administrateur" onClose={onClose} wide>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <ErrorBanner message={error} />
        <div className="grid md:grid-cols-2 gap-4">
          <Input label="Prénom" required error={errors.first_name && 'Requis'} {...register('first_name', { required: true })} />
          <Input label="Nom" required error={errors.last_name && 'Requis'} {...register('last_name', { required: true })} />
          <Input label="Post-nom" {...register('post_name')} />
          <Input label="Nom d'utilisateur" required error={errors.username && 'Lettres, chiffres, point, tiret (3 min.)'}
                 {...register('username', { required: true, pattern: /^[a-zA-Z0-9._-]{3,60}$/ })} />
          <Input label="N° national d'identité" required error={errors.national_id && 'Requis'} {...register('national_id', { required: true, minLength: 3 })} />
          <Input label="N° de service" required error={errors.service_number && 'Requis'} {...register('service_number', { required: true })} />
          <ScopeFields form={form} />
          <Input label="Téléphone" {...register('phone')} />
          <Input label="E-mail" type="email" {...register('email')} />
          <Input label="Adresse" {...register('address')} />
        </div>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" loading={isSubmitting}>Créer le compte</Button>
        </div>
      </form>
    </Modal>
  );
}

function ChangeRole({ admin, onClose, onSaved }: { admin: Admin; onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm<ScopeForm>({ defaultValues: {
    role: admin.role,
    scope_level: admin.scope_province_id ? 'province' : admin.scope_area_id ? 'area' : '',
    scope_province_id: admin.scope_province_id ?? '', scope_area_id: admin.scope_area_id ?? '',
  } });
  const onSubmit = async (v: ScopeForm) => {
    try { await api.put(`/admin/admins/${admin.id}/role`, scopeBody(v)); onSaved(); } catch (err) { setError(errorMessage(err)); }
  };
  return (
    <Modal title={`Rôle de ${admin.username}`} onClose={onClose}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <ErrorBanner message={error} />
        <ScopeFields form={form} />
        <p className="text-body-sm text-on-surface-variant">Les sessions de ce compte seront fermées pour appliquer les nouveaux droits.</p>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" loading={form.formState.isSubmitting}>Enregistrer</Button>
        </div>
      </form>
    </Modal>
  );
}

export function AdminsPage() {
  const me = useMe();
  const [filters, setFilters] = useState({ q: '', role: '', status: '', page: 1 });
  const { result, error, reload } = usePaged<Admin>('/admin/admins', filters);
  const [creating, setCreating] = useState(false);
  const [roleOf, setRoleOf] = useState<Admin | null>(null);
  const [password, setPassword] = useState<{ username: string; password: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (me?.role === 'ADMIN') return <Navigate to="/clinics" replace />;
  const isSuper = me?.role === 'SUPER_ADMIN';

  const act = async (fn: () => Promise<any>, after?: (data: any) => void) => {
    setActionError(null);
    try { const { data } = await fn(); after?.(data); reload(); } catch (err) { setActionError(errorMessage(err)); }
  };

  return (
    <>
      <PageHeader title="Administrateurs" subtitle="Super administrateurs, administrateurs et auditeurs"
                  action={isSuper && <Button onClick={() => setCreating(true)}><Plus className="w-4 h-4 mr-1 inline" /> Nouvel administrateur</Button>} />
      <Card>
        <div className="grid md:grid-cols-3 gap-3 mb-4">
          <Input label="Rechercher" placeholder="Nom ou identifiant" value={filters.q}
                 onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })} />
          <Select label="Rôle" placeholder="Tous" value={filters.role} options={ROLE_OPTIONS}
                  onChange={(e) => setFilters({ ...filters, role: e.target.value, page: 1 })} />
          <Select label="Statut" placeholder="Tous" value={filters.status}
                  options={[{ value: 'ACTIVE', label: 'Actif' }, { value: 'INACTIVE', label: 'Inactif' }]}
                  onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })} />
        </div>
        <ErrorBanner message={error ?? actionError} />
        <Table head={['Nom', 'Rôle', 'Zone', 'Statut', 'Dernière connexion', '']} empty={result?.data.length === 0}>
          {result?.data.map((a) => {
            const self = a.id === me?.id;
            return (
              <tr key={a.id} className="border-b border-outline-variant/50 last:border-0">
                <td className="py-3 pr-4"><p className="font-semibold text-ink">{a.first_name} {a.last_name}{self && ' (vous)'}</p><p className="text-on-surface-variant">{a.username}</p></td>
                <td className="py-3 pr-4">{ROLE_LABELS[a.role]}</td>
                <td className="py-3 pr-4">{scopeText(a)}</td>
                <td className="py-3 pr-4 space-x-1">
                  <StatusBadge status={a.status} />
                  {a.locked && <Badge tone="red">Verrouillé</Badge>}
                  {a.must_change_password && <Badge tone="amber">Provisoire</Badge>}
                </td>
                <td className="py-3 pr-4">{formatDate(a.last_login, true)}</td>
                <td className="py-3 text-right whitespace-nowrap">
                  {isSuper && !self && <>
                    <button title="Changer le rôle" className="p-2 hover:bg-gray-100 rounded" onClick={() => setRoleOf(a)}><ShieldCheck className="w-4 h-4" /></button>
                    <button title="Nouveau mot de passe provisoire" className="p-2 hover:bg-gray-100 rounded"
                            onClick={() => confirm(`Réinitialiser le mot de passe de ${a.username} ?`) &&
                              act(() => api.post(`/admin/admins/${a.id}/reset-password`), (d) => setPassword({ username: a.username, password: d.oneTimePassword }))}>
                      <KeyRound className="w-4 h-4" />
                    </button>
                    {a.locked && <button title="Déverrouiller" className="p-2 hover:bg-gray-100 rounded"
                                         onClick={() => act(() => api.post(`/admin/admins/${a.id}/unlock`))}><Unlock className="w-4 h-4" /></button>}
                    <button title={a.status === 'ACTIVE' ? 'Désactiver' : 'Activer'} className="p-2 hover:bg-gray-100 rounded"
                            onClick={() => act(() => api.post(`/admin/admins/${a.id}/${a.status === 'ACTIVE' ? 'deactivate' : 'activate'}`))}>
                      <Power className="w-4 h-4" />
                    </button>
                    <button title="Supprimer" className="p-2 hover:bg-red-50 text-error rounded"
                            onClick={() => confirm(`Supprimer définitivement ${a.username} ?`) && act(() => api.delete(`/admin/admins/${a.id}`))}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>}
                </td>
              </tr>
            );
          })}
        </Table>
        {result && <Pagination page={result.page} totalPages={result.totalPages} total={result.total}
                               onChange={(page) => setFilters({ ...filters, page })} />}
      </Card>
      {creating && <CreateAdmin onClose={() => setCreating(false)}
                                onCreated={(u, pw) => { setCreating(false); setPassword({ username: u, password: pw }); reload(); }} />}
      {roleOf && <ChangeRole admin={roleOf} onClose={() => setRoleOf(null)} onSaved={() => { setRoleOf(null); reload(); }} />}
      {password && <OneTimePassword username={password.username} password={password.password} onClose={() => setPassword(null)} />}
    </>
  );
}
