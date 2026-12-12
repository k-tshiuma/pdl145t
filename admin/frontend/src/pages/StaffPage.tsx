import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { CheckCircle2, KeyRound, Lock, Plus, Power, RotateCcw, Trash2, Unlock, Users } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { areaLabel, useGeo, usePaged } from '../services/hooks';
import { canEdit, useMe } from '../stores/auth.store';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Badge, Card, ErrorBanner, formatDate, Modal, OneTimePassword, PageHeader, Pagination, StatCard, StatusBadge, Table } from '../components/ui/kit';
import { CATEGORY_LABELS, type Clinic, type Staff, type StaffCategory } from '../types';

const CATEGORY_OPTIONS = Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }));

/** Active clinics the admin may assign staff to (the API limits them to the admin's scope). */
function useClinicOptions() {
  const [clinics, setClinics] = useState<Clinic[]>([]);
  useEffect(() => {
    api.get('/admin/clinics', { params: { status: 'ACTIVE', limit: 200 } }).then(({ data }) => setClinics(data.data.data));
  }, []);
  return clinics.map((c) => ({ value: c.id, label: `${c.name} — ${c.area_name}` }));
}

/** Clinic for clinic staff, territory or city for civil registrars. */
function AssignmentFields({ category, register, errors }: { category: string; register: any; errors: any }) {
  const clinicOptions = useClinicOptions();
  const { areas } = useGeo();
  return category === 'CIVIL_REGISTRAR'
    ? <Select label="Territoire ou ville" required placeholder="Choisir"
              options={areas.map((a) => ({ value: a.id, label: areaLabel(a) }))}
              error={errors.area_id && 'Affectation requise'} {...register('area_id', { required: true })} />
    : <Select label="Centre de santé" required placeholder="Choisir un centre" options={clinicOptions}
              error={errors.clinic_id && 'Affectation requise'} {...register('clinic_id', { required: true })} />;
}

interface StaffForm {
  first_name: string; last_name: string; post_name: string; national_id: string; service_number: string;
  category: StaffCategory; username: string; email: string; phone: string; current_address: string;
  origin_address: string; employment_start_date: string; clinic_id: string; area_id: string;
}

function CreateStaff({ onClose, onCreated }: { onClose: () => void; onCreated: (username: string, password: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, watch, formState: { errors, isSubmitting } } = useForm<StaffForm>({ defaultValues: { category: 'NURSE' } });
  const category = watch('category');

  const onSubmit = async (values: StaffForm) => {
    setError(null);
    const { clinic_id, area_id, ...rest } = values;
    const target = category === 'CIVIL_REGISTRAR' ? { area_id } : { clinic_id };
    try {
      const { data } = await api.post('/admin/staff', { ...rest, ...target, employment_start_date: rest.employment_start_date || null });
      onCreated(values.username, data.oneTimePassword);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Modal title="Nouveau membre du personnel" onClose={onClose} wide>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <ErrorBanner message={error} />
        <div className="grid md:grid-cols-2 gap-4">
          <Input label="Prénom" required error={errors.first_name && 'Requis'} {...register('first_name', { required: true })} />
          <Input label="Nom" required error={errors.last_name && 'Requis'} {...register('last_name', { required: true })} />
          <Input label="Post-nom" {...register('post_name')} />
          <Select label="Catégorie" required options={CATEGORY_OPTIONS} {...register('category', { required: true })} />
          <Input label="N° national d'identité" required isIdField error={errors.national_id && 'Requis (3 caractères minimum)'}
                 {...register('national_id', { required: true, minLength: 3 })} />
          <Input label="N° de service" required isIdField error={errors.service_number && 'Requis'} {...register('service_number', { required: true })} />
          <Input label="Nom d'utilisateur" required placeholder="ex: marie.kabila"
                 error={errors.username && 'Lettres, chiffres, point, tiret (3 caractères minimum)'}
                 {...register('username', { required: true, pattern: /^[a-zA-Z0-9._-]{3,60}$/ })} />
          <AssignmentFields category={category} register={register} errors={errors} />
          <Input label="Téléphone" {...register('phone')} />
          <Input label="E-mail" type="email" {...register('email')} />
          <Input label="Adresse actuelle" {...register('current_address')} />
          <Input label="Adresse d'origine" {...register('origin_address')} />
          <Input label="Date d'entrée en fonction" type="date" {...register('employment_start_date')} />
        </div>
        <p className="text-[12px] text-[#5A647A] bg-[#F5F6FC] border border-[#E4E7F4] rounded-lg px-3.5 py-2.5">
          Un mot de passe provisoire sera généré et affiché une seule fois.
        </p>
        <div className="flex justify-end gap-2.5 pt-2 border-t border-[#ECEEF8]">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" loading={isSubmitting}>Créer le compte</Button>
        </div>
      </form>
    </Modal>
  );
}

function StaffDetail({ staffId, onClose, onChanged, onPassword }: {
  staffId: string; onClose: () => void; onChanged: () => void; onPassword: (username: string, password: string) => void;
}) {
  const me = useMe();
  const editable = canEdit(me);
  const [staff, setStaff] = useState<Staff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const profile = useForm<Partial<StaffForm>>();
  const move = useForm<{ clinic_id: string; area_id: string }>();

  const load = () => api.get(`/admin/staff/${staffId}`).then(({ data }) => {
    setStaff(data.data);
    const s: Staff = data.data;
    profile.reset({ first_name: s.first_name, last_name: s.last_name, post_name: s.post_name ?? '', national_id: s.national_id ?? '',
                    service_number: s.service_number ?? '', phone: s.phone ?? '', email: s.email ?? '',
                    current_address: s.current_address ?? '', origin_address: s.origin_address ?? '' });
  }).catch((err) => setError(errorMessage(err)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [staffId]);

  const act = async (fn: () => Promise<any>, after?: (data: any) => void) => {
    setError(null);
    try {
      const { data } = await fn();
      after?.(data);
      if (data?.data) setStaff(data.data);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (!staff) {
    return (
      <Modal title="Personnel" onClose={onClose}>
        <ErrorBanner message={error} />
        {!error && <p className="text-sm text-[#5A647A] py-4 text-center">Chargement…</p>}
      </Modal>
    );
  }

  return (
    <Modal title={`${staff.first_name} ${staff.last_name}`} onClose={onClose} wide>
      <div className="space-y-6">
        <ErrorBanner message={error} />
        <div className="flex flex-wrap items-center gap-2 bg-[#F5F6FC] border border-[#E4E7F4] rounded-lg px-3.5 py-2.5">
          <Badge tone="blue">{CATEGORY_LABELS[staff.category]}</Badge>
          <StatusBadge status={staff.status} />
          {staff.locked && <Badge tone="red">Verrouillé</Badge>}
          {staff.must_change_password && <Badge tone="amber">Mot de passe provisoire</Badge>}
          <span className="text-[12px] text-[#5A647A] ml-auto">
            <strong className="text-[#06485A] font-mono">{staff.username}</strong> · dernière connexion : {formatDate(staff.last_login, true)}
          </span>
        </div>

        {editable && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => confirm('Générer un nouveau mot de passe provisoire ? Les sessions en cours seront fermées.') &&
                act(() => api.post(`/admin/staff/${staff.id}/reset-password`), (d) => onPassword(staff.username, d.oneTimePassword))}
            >
              <KeyRound className="w-3.5 h-3.5" /> Réinitialiser le mot de passe
            </Button>
            {staff.locked && (
              <Button size="sm" variant="info" onClick={() => act(() => api.post(`/admin/staff/${staff.id}/unlock`))}>
                <Unlock className="w-3.5 h-3.5" /> Déverrouiller
              </Button>
            )}
            <Button
              size="sm"
              variant={staff.status === 'ACTIVE' ? 'danger' : 'primary'}
              onClick={() => act(() => api.post(`/admin/staff/${staff.id}/${staff.status === 'ACTIVE' ? 'deactivate' : 'activate'}`))}
            >
              <Power className="w-3.5 h-3.5" /> {staff.status === 'ACTIVE' ? 'Désactiver' : 'Réactiver'}
            </Button>
            {me?.role === 'SUPER_ADMIN' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => confirm('Supprimer définitivement ce compte ?') &&
                  act(() => api.delete(`/admin/staff/${staff.id}`), () => onClose())}
              >
                <Trash2 className="w-3.5 h-3.5 text-[#DC2626]" /> Supprimer
              </Button>
            )}
          </div>
        )}

        <section>
          <h3 className="text-[14px] font-bold text-[#06485A] mb-2.5">Affectation</h3>
          <Table head={['Affectation', 'Du', 'Au']} empty={!staff.assignments?.length}>
            {staff.assignments?.map((a) => (
              <tr key={a.id} className="hover:bg-[#F5F6FC]">
                <td className="py-2 px-3.5">
                  <span className="font-medium text-[#1B2432]">{a.clinic_name ?? a.area_name}</span>
                  {!a.ends_on && <span className="ml-2"><Badge tone="green">actuelle</Badge></span>}
                </td>
                <td className="py-2 px-3.5 tabular-nums">{formatDate(a.starts_on)}</td>
                <td className="py-2 px-3.5 tabular-nums">{formatDate(a.ends_on)}</td>
              </tr>
            ))}
          </Table>
          {editable && staff.status === 'ACTIVE' && (
            <form
              className="flex flex-wrap items-end gap-3 mt-3 bg-[#F5F6FC] p-3 rounded-lg border border-[#E4E7F4]"
              onSubmit={move.handleSubmit((v) => act(() => api.post(`/admin/staff/${staff.id}/assignment`,
                staff.category === 'CIVIL_REGISTRAR' ? { area_id: v.area_id } : { clinic_id: v.clinic_id })))}
            >
              <div className="flex-1 min-w-[16rem]">
                <AssignmentFields category={staff.category} register={move.register} errors={move.formState.errors} />
              </div>
              <Button type="submit" size="sm">Réaffecter</Button>
            </form>
          )}
        </section>

        <section>
          <h3 className="text-[14px] font-bold text-[#06485A] mb-2.5">Informations</h3>
          <form onSubmit={profile.handleSubmit((v) => act(() => api.patch(`/admin/staff/${staff.id}`, v)))}>
            <fieldset disabled={!editable} className="grid md:grid-cols-2 gap-4">
              <Input label="Prénom" {...profile.register('first_name')} />
              <Input label="Nom" {...profile.register('last_name')} />
              <Input label="Post-nom" {...profile.register('post_name')} />
              <Input label="N° national d'identité" isIdField {...profile.register('national_id')} />
              <Input label="N° de service" isIdField {...profile.register('service_number')} />
              <Input label="Téléphone" {...profile.register('phone')} />
              <Input label="E-mail" {...profile.register('email')} />
              <Input label="Adresse actuelle" {...profile.register('current_address')} />
              <Input label="Adresse d'origine" {...profile.register('origin_address')} />
            </fieldset>
            {editable && (
              <div className="flex justify-end mt-4 pt-3 border-t border-[#ECEEF8]">
                <Button type="submit" size="sm">Enregistrer</Button>
              </div>
            )}
          </form>
        </section>
      </div>
    </Modal>
  );
}

export function StaffPage() {
  const me = useMe();
  const [filters, setFilters] = useState({ q: '', category: '', status: '', page: 1 });
  const { result, error, reload } = usePaged<Staff>('/admin/staff', filters);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [password, setPassword] = useState<{ username: string; password: string } | null>(null);

  const pageRows = result?.data ?? [];
  const activeCount = pageRows.filter((s) => s.status === 'ACTIVE').length;
  const provisionalCount = pageRows.filter((s) => s.must_change_password).length;
  const lockedCount = pageRows.filter((s) => s.locked).length;
  const hasFilters = Boolean(filters.q || filters.category || filters.status);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Personnel"
        subtitle="Médecins, infirmier·ères, aides-soignant·es et officiers d'état civil"
        action={
          canEdit(me) && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="w-4 h-4" /> Nouveau compte
            </Button>
          )
        }
      />

      {/* Executive KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <StatCard
          label="Total comptes personnel"
          value={result?.total ?? 0}
          hint={hasFilters ? 'Résultats filtrés' : 'Personnel enregistré'}
          icon={<Users className="w-4 h-4" />}
          accent="#06485A"
        />
        <StatCard
          label="Comptes actifs (page)"
          value={`${activeCount} / ${pageRows.length}`}
          hint="Accès autorisé"
          icon={<CheckCircle2 className="w-4 h-4" />}
          accent="#0879B9"
        />
        <StatCard
          label="Mots de passe provisoires"
          value={provisionalCount}
          hint="Sur la page courante"
          icon={<KeyRound className="w-4 h-4" />}
          accent="#9566A8"
        />
        <StatCard
          label="Comptes verrouillés"
          value={lockedCount}
          hint="Sur la page courante"
          icon={<Lock className="w-4 h-4" />}
          accent="#4A1D6B"
        />
      </div>

      <Card>
        <div className="bg-[#F5F6FC] border border-[#E4E7F4] rounded-lg p-3.5 mb-4">
          <div className="grid md:grid-cols-3 gap-3">
            <Input
              label="Rechercher"
              placeholder="Nom, identifiant, n° national ou de service"
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value, page: 1 })}
            />
            <Select
              label="Catégorie"
              placeholder="Toutes"
              value={filters.category}
              options={CATEGORY_OPTIONS}
              onChange={(e) => setFilters({ ...filters, category: e.target.value, page: 1 })}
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
                onClick={() => setFilters({ q: '', category: '', status: '', page: 1 })}
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0879B9] hover:text-[#06485A] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Réinitialiser les filtres
              </button>
            </div>
          )}
        </div>

        <ErrorBanner message={error} />

        <Table head={['Nom', 'Catégorie', 'Affectation', 'Statut', 'Dernière connexion']} empty={result?.data.length === 0}>
          {result?.data.map((s) => (
            <tr
              key={s.id}
              onClick={() => setOpenId(s.id)}
              className="cursor-pointer hover:bg-[#F5F6FC] transition-colors"
            >
              <td className="py-2.5 px-3.5">
                <p className="font-semibold text-[#1B2432]">{s.first_name} {s.last_name}</p>
                <p className="text-[11.5px] font-mono text-[#5A647A]">{s.username}</p>
              </td>
              <td className="py-2.5 px-3.5">
                <Badge tone="teal">{CATEGORY_LABELS[s.category]}</Badge>
              </td>
              <td className="py-2.5 px-3.5 text-[#1B2432]">{s.clinic_name ?? s.area_name ?? '—'}</td>
              <td className="py-2.5 px-3.5 space-x-1 whitespace-nowrap">
                <StatusBadge status={s.status} />
                {s.locked && <Badge tone="red">Verrouillé</Badge>}
                {s.must_change_password && <Badge tone="amber">Provisoire</Badge>}
              </td>
              <td className="py-2.5 px-3.5 text-[#5A647A] tabular-nums whitespace-nowrap">
                {formatDate(s.last_login, true)}
              </td>
            </tr>
          ))}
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

      {creating && (
        <CreateStaff
          onClose={() => setCreating(false)}
          onCreated={(username, pw) => { setCreating(false); setPassword({ username, password: pw }); reload(); }}
        />
      )}
      {openId && (
        <StaffDetail
          staffId={openId}
          onClose={() => { setOpenId(null); reload(); }}
          onChanged={reload}
          onPassword={(username, pw) => setPassword({ username, password: pw })}
        />
      )}
      {password && (
        <OneTimePassword
          username={password.username}
          password={password.password}
          onClose={() => setPassword(null)}
        />
      )}
    </div>
  );
}
