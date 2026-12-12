import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Baby, Download, FileText, Stethoscope, Syringe, ShieldPlus, UserRound, X, ChevronRight } from 'lucide-react';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/auth.store';
import { Button } from '../../components/ui/Button';
import { SectionCard, Notice } from '../../components/ui/Card';
import { Avatar, StatusChip } from '../../components/ui/Display';
import { ActState, BIRTH_TYPE, CARE, CIVIL_STATUS, GENDER, VACCINE, actChip, fullName, moment, wallTime } from './labels';

export type DetailTarget = { type: 'birth' | 'parent'; id: string };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = Record<string, any>;

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  const shown = rows.filter(([, v]) => v !== undefined && v !== null && v !== '');
  return (
    <dl className="bg-subtle rounded-tile divide-y divide-line px-4">
      {shown.map(([label, value]) => (
        <div key={label} className="grid grid-cols-1 sm:grid-cols-[11rem_1fr] gap-0.5 sm:gap-3 py-2.5">
          <dt className="text-body-sm font-medium text-muted">{label}</dt>
          <dd className="text-body-md text-heading break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const address = (p: Any) => [p.address_avenue && `${p.address_avenue} ${p.address_number ?? ''}`.trim(), p.address_quarter_village,
  p.address_commune_sector, p.address_city ?? p.address_territory, p.address_province].filter(Boolean).join(', ');
const yesNo = (v: boolean | null | undefined) => (v === true ? 'Oui' : v === false ? 'Non' : undefined);

function ParentBlock({ title, parent, unknown, reason, onOpen }: {
  title: string; parent: Any | null; unknown: boolean; reason?: string | null; onOpen: (id: string) => void;
}) {
  return (
    <SectionCard title={title} icon={<UserRound />}
      right={parent && !unknown ? (
        <Button size="sm" variant="secondary" className="gap-1" onClick={() => onOpen(parent.id)}>
          Fiche du parent <ChevronRight className="w-4 h-4" />
        </Button>
      ) : undefined}>
      {unknown ? (
        <Notice tone="warn">{title === 'Père' ? 'Père inconnu' : 'Mère inconnue'}{reason ? ` — ${reason}` : ''}</Notice>
      ) : parent ? (
        <Rows rows={[
          ['Nom complet', fullName(parent)],
          ["Numéro d'Identité", parent.nin ? <span className="font-id">{parent.nin}</span> : 'Non renseigné'],
          ['Date de naissance', parent.birth_date ? wallTime(parent.birth_date) : 'Non renseignée'],
          ['État civil', CIVIL_STATUS[parent.civil_status ?? '']],
          ['Téléphone', parent.phone],
          ['Email', parent.email],
          ['Profession', parent.profession],
          ['Adresse', address(parent)],
        ]} />
      ) : (
        <p className="text-body-sm text-muted">Informations non disponibles</p>
      )}
    </SectionCard>
  );
}

function BirthView({ data, onOpenParent }: { data: Any; onOpenParent: (id: string) => void }) {
  const role = useAuthStore((s) => s.user?.roleName);
  const canDownload = role === 'DOCTOR' || role === 'NURSE';
  const [error, setError] = useState<string | null>(null);
  const { birth, father, mother, clinical, vaccines, care, certificate } = data;
  const chip = actChip(certificate?.act_state as ActState, birth.status);

  const download = async () => {
    setError(null);
    try {
      const response = await api.get(`/births/${birth.id}/certificate/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.download = `acte_naissance_${birth.id}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Téléchargement impossible — réessayez dans un instant.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Avatar name={fullName(birth)} size="lg" />
        <div className="min-w-0">
          <h3 className="text-headline-md font-bold text-heading">{fullName(birth)}</h3>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <StatusChip tone={chip.tone}>{chip.label}</StatusChip>
            {birth.system_id && <span className="text-body-sm font-id text-heading">{birth.system_id}</span>}
          </div>
        </div>
      </div>

      <SectionCard title="Enfant" icon={<Baby />}>
        <Rows rows={[
          ['Date et heure de naissance', wallTime(birth.birth_datetime)],
          ['Lieu de naissance', birth.birth_place || 'Non renseigné'],
          ['Sexe', GENDER[birth.gender ?? ''] ?? 'Non renseigné'],
          ['Type de naissance', `${BIRTH_TYPE[birth.birth_type] ?? birth.birth_type}${birth.birth_order > 1 ? ` (n° ${birth.birth_order})` : ''}`],
          ['Identifiant système', birth.system_id ? <span className="font-id">{birth.system_id}</span> : 'Non attribué'],
          ['Enregistré par', birth.registered_by ? `${birth.registered_by}, le ${moment(birth.recorded_at ?? birth.created_at)}` : moment(birth.created_at)],
          ['Confirmé par', birth.confirmed_by && birth.registered_by !== birth.confirmed_by ? `${birth.confirmed_by}, le ${moment(birth.validated_at)}` : undefined],
        ]} />
      </SectionCard>

      <SectionCard title="Acte de naissance" icon={<FileText />}
        right={certificate && certificate.act_state !== 'CANCELLED' && canDownload ? (
          <Button size="sm" className="gap-1" onClick={download}><Download className="w-4 h-4" /> Acte (PDF)</Button>
        ) : undefined}>
        {certificate ? (
          <Rows rows={[
            ["N° de l'acte", certificate.certificate_number ?? "En attente d'attribution"],
            ['Statut', <StatusChip key="s" tone={chip.tone}>{chip.label}</StatusChip>],
            ['Délivré par', certificate.issued_by ? `${certificate.issued_by}, le ${moment(certificate.issued_at)}` : moment(certificate.issued_at)],
            ["Validé par l'officier d'état civil", certificate.validated_by ? `${certificate.validated_by}, le ${moment(certificate.validated_at)}` : undefined],
            ['Refusé par', certificate.refused_at ? `${certificate.refused_by ?? "l'officier d'état civil"}, le ${moment(certificate.refused_at)}` : undefined],
            ['Motif du refus', certificate.rejection_reason],
            ['Historique', certificate.notes ? <span className="whitespace-pre-line">{certificate.notes}</span> : undefined],
          ]} />
        ) : (
          <p className="text-body-sm text-muted">
            {birth.status === 'DRAFT'
              ? "Un médecin ou un infirmier doit confirmer l'enregistrement pour délivrer l'identifiant et l'acte."
              : 'Aucun acte pour cette naissance.'}
          </p>
        )}
        {error && <p className="text-body-sm text-danger-fg" role="alert">{error}</p>}
      </SectionCard>

      <ParentBlock title="Mère" parent={mother} unknown={birth.mother_unknown} reason={birth.mother_unknown_reason} onOpen={onOpenParent} />
      <ParentBlock title="Père" parent={father} unknown={birth.father_unknown} reason={birth.father_unknown_reason} onOpen={onOpenParent} />

      <SectionCard title="Examen clinique" icon={<Stethoscope />}>
        {clinical ? (
          <Rows rows={[
            ['Apgar à 1 minute', clinical.apgar_1min ?? '—'],
            ['Apgar à 5 minutes', clinical.apgar_5min ?? '—'],
            ['Notes Apgar', clinical.apgar_notes],
            ['SpO₂ (%)', clinical.pulse_oximetry_value ?? undefined],
            ['Groupe sanguin', clinical.blood_group ? `${clinical.blood_group === 'UNKNOWN' ? 'Non déterminé' : clinical.blood_group} ${clinical.blood_rhesus === 'POS' ? 'Rh+' : clinical.blood_rhesus === 'NEG' ? 'Rh-' : ''}`.trim() : undefined],
            ['Examen physique réalisé', yesNo(clinical.physical_exam_done)],
            ["Date et heure de l'examen", clinical.physical_exam_datetime ? wallTime(clinical.physical_exam_datetime) : undefined],
            ["Professionnel ayant réalisé l'examen", clinical.physical_exam_professional],
            ['Observations / Résultats', clinical.physical_exam_results ?? clinical.physical_exam_notes],
          ]} />
        ) : <p className="text-body-sm text-muted">Non renseigné</p>}
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard title="Vaccins" icon={<Syringe />} tone="neutral">
          {vaccines.length ? (
            <Rows rows={vaccines.map((v: Any) => [VACCINE[v.vaccine_type] ?? v.vaccine_type,
              v.administered ? `Administré${v.administered_at ? ` le ${wallTime(v.administered_at)}` : ''}${v.batch_number ? ` · lot ${v.batch_number}` : ''}`
                : `Non administré${v.non_administration_reason ? ` — ${v.non_administration_reason}` : ''}`])} />
          ) : <p className="text-body-sm text-muted">Non renseigné</p>}
        </SectionCard>
        <SectionCard title="Soins préventifs" icon={<ShieldPlus />} tone="ok">
          {care.length ? (
            <Rows rows={care.map((c: Any) => [CARE[c.care_type] ?? c.care_type,
              c.administered ? `Administrée${c.administered_at ? ` le ${wallTime(c.administered_at)}` : ''}${c.product ? ` · ${c.product}` : ''}`
                : `Non administrée${c.non_administration_reason ? ` — ${c.non_administration_reason}` : ''}`])} />
          ) : <p className="text-body-sm text-muted">Non renseigné</p>}
        </SectionCard>
      </div>
    </div>
  );
}

function ParentView({ data, onOpenBirth }: { data: Any; onOpenBirth: (id: string) => void }) {
  const { parent, children } = data;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Avatar name={fullName(parent)} size="lg" />
        <h3 className="text-headline-md font-bold text-heading min-w-0">{fullName(parent)}</h3>
      </div>
      <SectionCard title="Identité" icon={<UserRound />}>
        <Rows rows={[
          ["Numéro d'Identité", parent.nin ? <span className="font-id">{parent.nin}</span> : 'Non renseigné'],
          ['Date de naissance', parent.birth_date ? wallTime(parent.birth_date) : 'Non renseignée'],
          ['Sexe', GENDER[parent.gender ?? '']],
          ['État civil', CIVIL_STATUS[parent.civil_status ?? '']],
          ['Téléphone', parent.phone],
          ['Email', parent.email],
          ['Profession', parent.profession],
          ['Adresse', address(parent)],
          ['Enregistré le', moment(parent.created_at)],
        ]} />
      </SectionCard>
      <SectionCard title="Enfants nés dans ce centre" icon={<Baby />}>
        <ul className="divide-y divide-line">
          {children.map((c: Any) => {
            const chip = actChip(c.act_state, c.birth_status);
            return (
              <li key={c.birth_id} className="flex flex-wrap items-center gap-3 py-3">
                <Avatar name={fullName(c)} />
                <div className="flex-1 min-w-[10rem]">
                  <p className="font-bold text-heading">{fullName(c)}</p>
                  <p className="text-body-sm text-muted">
                    {c.role === 'FATHER' ? 'Père' : 'Mère'} · né(e) le {wallTime(c.birth_datetime)}
                  </p>
                </div>
                <StatusChip tone={chip.tone}>{chip.label}</StatusChip>
                <Button size="sm" variant="secondary" onClick={() => onOpenBirth(c.birth_id)}>Détails</Button>
              </li>
            );
          })}
        </ul>
      </SectionCard>
    </div>
  );
}

/**
 * Details panel (child + parents + act, or a parent and their children). Opening a parent from
 * a birth (or a child from a parent) stacks it; « Retour » goes back.
 */
export function RecordDetails({ target, onClose }: { target: DetailTarget; onClose: () => void }) {
  const [stack, setStack] = useState<DetailTarget[]>([target]);
  // The loaded record is kept with its key, so a parent view never renders a birth's data.
  const [loaded, setLoaded] = useState<{ key: string; data: Any } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const current = stack[stack.length - 1];
  const key = `${current.type}:${current.id}`;
  const data = loaded?.key === key ? loaded.data : null;

  useEffect(() => { setStack([target]); }, [target]);

  useEffect(() => {
    let alive = true;
    setError(null);
    api.get(`/records/${current.type === 'birth' ? 'births' : 'parents'}/${current.id}`)
      .then((r) => alive && setLoaded({ key: `${current.type}:${current.id}`, data: r.data.data }))
      .catch(() => alive && setError('Impossible de charger le dossier — vérifiez la connexion.'));
    return () => { alive = false; };
  }, [current.type, current.id]);

  // Focus the panel, close with Escape, give the focus back on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [onClose]);

  const push = (t: DetailTarget) => setStack((s) => [...s, t]);
  const title = current.type === 'birth' ? 'Détails de la naissance' : 'Fiche du parent';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-heading/40" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-labelledby="details-title" data-testid="record-details"
           className="relative w-full max-w-2xl h-full bg-app-canvas overflow-y-auto shadow-float">
        <div className="sticky top-0 z-10 bg-white border-b border-line px-4 py-3 flex items-center gap-2">
          {stack.length > 1 && (
            <button type="button" onClick={() => setStack((s) => s.slice(0, -1))} aria-label="Retour"
                    className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600">
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h2 id="details-title" className="flex-1 text-headline-sm font-bold text-heading">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fermer"
                  className="w-10 h-10 rounded-full border-[1.5px] border-line flex items-center justify-center hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 sm:p-6">
          {error && <Notice tone="danger" role="alert">{error}</Notice>}
          {!data && !error && <p className="text-heading/80">Chargement…</p>}
          {data && current.type === 'birth' && <BirthView data={data} onOpenParent={(id) => push({ type: 'parent', id })} />}
          {data && current.type === 'parent' && <ParentView data={data} onOpenBirth={(id) => push({ type: 'birth', id })} />}
        </div>
      </div>
    </div>
  );
}
