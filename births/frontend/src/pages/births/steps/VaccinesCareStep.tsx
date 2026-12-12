import { useForm } from 'react-hook-form';
import { Input } from '../../../components/ui/Input';
import { RadioGroup } from '../../../components/ui/RadioGroup';

import { useBirthDraftStore } from '../../../stores/birth-draft.store';
import { AlertCircle, Syringe, ShieldPlus, CalendarClock, Hash } from 'lucide-react';
import { SectionCard } from '../../../components/ui/Card';
import { StepTitle } from '../../../components/ui/Display';

interface VaccinesCareStepProps {
  onNext: () => void;
}

/**
 * Étape 6 : Vaccins et soins préventifs
 *
 * ⚠️ IMPORTANT — Design system rule :
 * La Vitamine K doit être affichée dans la section "Soins préventifs"
 * et NON dans la section "Vaccins".
 * Le banner suivant DOIT être affiché :
 * "La vitamine K est un soin préventif et non un vaccin."
 */
export function VaccinesCareStep({ onNext }: VaccinesCareStepProps) {
  const store = useBirthDraftStore();

  const { register, handleSubmit } = useForm({
    defaultValues: store.vaccinesData ?? {},
  });

  const onSubmit = (data: Record<string, unknown>) => {
    store.setVaccinesData(data);
    onNext();
  };

  return (
    <div className="space-y-4">
      <StepTitle title="Vaccins et soins préventifs">
        Enregistrement des vaccins administrés et des soins préventifs initiaux.
      </StepTitle>

      <div className="provisoire-banner">
        Les protocoles médicaux (produits, doses, délais) doivent être validés
        par le Ministère de la Santé RDC avant toute mise en production.
      </div>

      <form id="step-form" onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Section Vaccins */}
        <SectionCard title="Vaccins" icon={<Syringe />} tone="neutral">
          {/* Hépatite B */}
          <div className="space-y-3 bg-subtle rounded-tile p-4">
            <p className="text-body-lg font-bold text-heading">Hépatite B</p>
            <div className="grid grid-cols-1 gap-4">
              <RadioGroup
                label="Administré"
                options={[
                  { value: 'yes', label: 'Oui' },
                  { value: 'no', label: 'Non' },
                ]}
                {...register('hepatitis_b_administered')}
              />
              <Input
                label="Date et heure d'administration"
                type="datetime-local"
                icon={<CalendarClock />}
                {...register('hepatitis_b_date')}
              />
            </div>
            <Input
              label="Numéro de lot"
              icon={<Hash />}
              placeholder="Traçabilité pharmacovigilance"
              {...register('hepatitis_b_batch')}
            />
            <Input
              label="Si non administré, raison"
              {...register('hepatitis_b_reason')}
            />
          </div>

          {/* BCG */}
          <div className="space-y-3 bg-subtle rounded-tile p-4">
            <p className="text-body-lg font-bold text-heading">BCG</p>
            <div className="grid grid-cols-1 gap-4">
              <RadioGroup
                label="Administré"
                options={[
                  { value: 'yes', label: 'Oui' },
                  { value: 'no', label: 'Non' },
                ]}
                {...register('bcg_administered')}
              />
              <Input
                label="Date d'administration"
                type="date"
                icon={<CalendarClock />}
                {...register('bcg_date')}
              />
            </div>
            <Input
              label="Numéro de lot"
              icon={<Hash />}
              id="input-bcg-batch"
              {...register('bcg_batch')}
            />
          </div>
        </SectionCard>

        {/* Section Soins préventifs — SÉPARÉE des vaccins */}
        <SectionCard title="Soins préventifs" icon={<ShieldPlus />} tone="ok">
          {/* ⚠️ Banner OBLIGATOIRE (DESIGN.md rule) */}
          <div className="bg-ok-bg border border-ok-line rounded-field p-3 flex items-start gap-2">
            <AlertCircle className="w-5 h-5 text-ok-fg flex-shrink-0 mt-0.5" />
            <p className="text-body-sm text-ok-fg font-semibold">
              La vitamine K est un soin préventif et non un vaccin.
            </p>
          </div>

          {/* Vitamine K */}
          <div className="space-y-3 bg-subtle rounded-tile p-4">
            <p className="text-body-lg font-bold text-heading">Vitamine K</p>
            <div className="grid grid-cols-1 gap-4">
              <RadioGroup
                label="Administrée"
                options={[
                  { value: 'yes', label: 'Oui' },
                  { value: 'no', label: 'Non' },
                ]}
                {...register('vitamin_k_administered')}
              />
              <Input
                label="Date et heure"
                type="datetime-local"
                icon={<CalendarClock />}
                {...register('vitamin_k_date')}
              />
            </div>
            <Input
              label="Produit utilisé"
              {...register('vitamin_k_product')}
            />
          </div>

          {/* Pommade ophtalmique */}
          <div className="space-y-3 bg-subtle rounded-tile p-4">
            <p className="text-body-lg font-bold text-heading">Pommade ophtalmique</p>
            <div className="grid grid-cols-1 gap-4">
              <RadioGroup
                label="Administrée"
                options={[
                  { value: 'yes', label: 'Oui' },
                  { value: 'no', label: 'Non' },
                ]}
                {...register('ophthalmic_administered')}
              />
              <Input
                label="Date et heure"
                type="datetime-local"
                icon={<CalendarClock />}
                id="input-ophthalmic-date"
                {...register('ophthalmic_date')}
              />
            </div>
            <Input
              label="Notes"
              {...register('ophthalmic_notes')}
            />
          </div>
        </SectionCard>
      </form>
    </div>
  );
}
