import { useBirthDraftStore } from '../../../stores/birth-draft.store';
import { useState } from 'react';
import { AlertTriangle, Baby, UserRound } from 'lucide-react';
import { SectionCard, Notice } from '../../../components/ui/Card';
import { StepTitle } from '../../../components/ui/Display';
import { nowWithOffset, parentRef, submitRegistration } from '../../../offline/submit';

/**
 * Étape 7 : Récapitulatif — Revue complète avant validation.
 *
 * Confirming saves the whole registration (parents, child, clinical exam, vaccines) on the
 * device, encrypted, then sends it to the server; offline, it is sent automatically later.
 */
export function SummaryStep() {
  const store = useBirthDraftStore();
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (!store.birthId || !store.childData) return;
    setError(null);
    const child = store.childData;
    const registration = {
      client_id: store.birthId,
      recorded_at: nowWithOffset(),
      offline: !navigator.onLine,
      father: parentRef(store.fatherId, store.fatherData, store.fatherUnknown),
      mother: parentRef(store.motherId, store.motherData, store.motherUnknown),
      father_unknown: store.fatherUnknown,
      mother_unknown: store.motherUnknown,
      child: {
        first_names: child.first_names ?? '',
        last_name: child.last_name ?? '',
        post_names: child.post_names,
        birth_datetime: child.birth_datetime ?? '',
        birth_place: child.birth_place,
        gender: child.gender,
        birth_type: child.birth_type ?? 'SINGLE',
        birth_order: child.birth_order ?? 1,
      },
      clinical: store.clinicalData,
      vaccines: store.vaccinesData,
    };
    const mother = store.motherData ? `${store.motherData.first_names} ${store.motherData.last_name}` : null;
    try {
      const result = await submitRegistration(registration, {
        child: `${child.first_names ?? ''} ${child.last_name ?? ''}`.trim(),
        mother,
        birth: child.birth_datetime ?? '',
      });
      if (result === null) {
        store.setSubmitOutcome('queued');               // offline: sent automatically later
      } else if (result.status === 'rejected') {
        setError(result.error ?? "L'enregistrement a été refusé");
        return;
      } else {
        if (result.child_system_id) store.setChildData({ ...child, system_id: result.child_system_id });
        store.setSubmitOutcome(result.status === 'saved_as_draft' ? 'draft' : 'created');
      }
      store.nextStep(); // → certificate step
    } catch (err: any) {
      setError(err?.message ?? 'Erreur lors de la validation');
    }
  };

  return (
    <form id="step-form" onSubmit={(e) => { e.preventDefault(); handleConfirm(); }} className="space-y-4">
      <StepTitle title="Récapitulatif">
        Vérifiez les informations avant de valider l'enregistrement.
      </StepTitle>

      {error && (
        <Notice tone="danger" className="text-body-md font-medium">
          ⚠️ {error}
        </Notice>
      )}

      {/* Résumé enfant */}
      <SummarySection title="Nouveau-né" icon={<Baby />}>
        <SummaryField label="Nom complet" value={`${store.childData?.first_names ?? ''} ${store.childData?.last_name ?? ''} ${store.childData?.post_names ?? ''}`.replace(/\s+/g, ' ').trim() || 'Non renseigné'} />
        <SummaryField label="Date/heure de naissance" value={store.childData?.birth_datetime ?? 'Non renseigné'} />
        <SummaryField label="Sexe" value={store.childData?.gender ?? 'Non renseigné'} />
        <SummaryField label="Type de naissance" value={store.childData?.birth_type ?? 'SINGLE'} />
      </SummarySection>

      {/* Résumé père */}
      <SummarySection title="Père" icon={<UserRound />}>
        {store.fatherUnknown ? (
          <Notice tone="warn" icon={<AlertTriangle />}>
            <span className="text-body-md">Père inconnu — ⚠️ À valider par l'autorité compétente</span>
          </Notice>
        ) : (
          <>
            <SummaryField label="Nom complet" value={`${store.fatherData?.first_names ?? ''} ${store.fatherData?.last_name ?? ''} ${store.fatherData?.post_names ?? ''}`.replace(/\s+/g, ' ').trim() || 'Non renseigné'} />
            <SummaryField label="Numéro d'Identité" value={store.fatherData?.nin ?? 'Non renseigné'} isId />
          </>
        )}
      </SummarySection>

      {/* Résumé mère */}
      <SummarySection title="Mère" icon={<UserRound />}>
        {store.motherUnknown ? (
          <Notice tone="warn" icon={<AlertTriangle />}>
            <span className="text-body-md">Mère inconnue — ⚠️ À valider par l'autorité compétente</span>
          </Notice>
        ) : (
          <>
            <SummaryField label="Nom complet" value={`${store.motherData?.first_names ?? ''} ${store.motherData?.last_name ?? ''} ${store.motherData?.post_names ?? ''}`.replace(/\s+/g, ' ').trim() || 'Non renseigné'} />
            <SummaryField label="Numéro d'Identité" value={store.motherData?.nin ?? 'Non renseigné'} isId />
          </>
        )}
      </SummarySection>

      <div className="provisoire-banner">
        L'acte généré sera un document de PRÉ-ENREGISTREMENT. Il ne constitue pas
        un acte de naissance juridiquement valable sans validation officielle.
      </div>
    </form>
  );
}

function SummarySection({ title, children, icon }: { title: string; children: React.ReactNode; icon: React.ReactNode }) {
  return (
    <SectionCard title={title} icon={icon}>
      <dl className="bg-subtle rounded-tile divide-y divide-line px-4">{children}</dl>
    </SectionCard>
  );
}

function SummaryField({ label, value, isId }: { label: string; value: string; isId?: boolean }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-3 py-2.5">
      <dt className="text-body-sm font-medium text-muted sm:min-w-[180px]">{label} :</dt>
      <dd className={`text-body-md text-heading font-semibold ${isId ? 'font-id' : ''}`}>{value}</dd>
    </div>
  );
}
