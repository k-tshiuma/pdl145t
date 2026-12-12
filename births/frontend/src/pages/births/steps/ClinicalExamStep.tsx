import { useForm } from 'react-hook-form';
import { Input } from '../../../components/ui/Input';
import { RadioGroup } from '../../../components/ui/RadioGroup';

import { useBirthDraftStore } from '../../../stores/birth-draft.store';
import { ValueInput } from '../../../components/ui/ValueInput';
import { SectionCard } from '../../../components/ui/Card';
import { StepTitle } from '../../../components/ui/Display';
import { Stethoscope, HeartPulse, Droplet, Activity, Timer, CalendarClock, UserRound } from 'lucide-react';

interface ClinicalExamStepProps {
  onNext: () => void;
}

/**
 * Étape 5 : Examen clinique du nouveau-né
 *
 * ⚠️ AVERTISSEMENT MÉDICAL :
 * Aucun seuil clinique n'est imposé par ce formulaire.
 * L'interprétation des résultats est de la responsabilité exclusive
 * du professionnel de santé qualifié.
 */
export function ClinicalExamStep({ onNext }: ClinicalExamStepProps) {
  const store = useBirthDraftStore();

  const { register, handleSubmit } = useForm({
    defaultValues: store.clinicalData ?? {},
  });

  const onSubmit = (data: Record<string, unknown>) => {
    store.setClinicalData(data);
    onNext();
  };

  return (
    <div className="space-y-4">
      <StepTitle title="Examen clinique">
        Résultats de l'examen clinique du nouveau-né.
      </StepTitle>

      {/* Avertissement médical */}
      <div className="provisoire-banner">
        Les seuils cliniques et protocoles médicaux doivent être validés par le Ministère de la Santé RDC.
        Ce formulaire enregistre uniquement les données brutes sans interprétation automatique.
      </div>

      <form id="step-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {/* Examen physique général */}
        <SectionCard title="Examen physique général" icon={<Stethoscope />}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <RadioGroup
              label="Réalisé"
              options={[
                { value: 'yes', label: 'Oui' },
                { value: 'no', label: 'Non' },
              ]}
              {...register('physical_exam_done')}
            />
            <Input
              label="Date et heure de l'examen"
              type="datetime-local"
              icon={<CalendarClock />}
              {...register('exam_date')}
            />
          </div>
          <Input
            label="Professionnel ayant réalisé l'examen"
            icon={<UserRound />}
            {...register('exam_professional')}
          />
          <Input
            label="Observations / Résultats"
            {...register('physical_exam_notes')}
          />
        </SectionCard>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {/* Score d'Apgar */}
          <SectionCard title="Score d'Apgar" icon={<HeartPulse />}>
            <div className="grid grid-cols-1 gap-3">
              <ValueInput
                label="Apgar à 1 minute"
                icon={<Timer />}
                unit="/10"
                type="number"
                min={0}
                max={10}
                placeholder="0-10"
                {...register('apgar_1min')}
              />
              <ValueInput
                label="Apgar à 5 minutes"
                icon={<Timer />}
                unit="/10"
                type="number"
                min={0}
                max={10}
                placeholder="0-10"
                {...register('apgar_5min')}
              />
            </div>
            <Input
              label="Notes Apgar"
              placeholder="Observations..."
              {...register('apgar_notes')}
            />
          </SectionCard>

          {/* Oxymétrie de pouls */}
          <SectionCard title="Oxymétrie de pouls" icon={<Activity />}>
            <ValueInput
              label="SpO₂ (%)"
              icon={<Activity />}
              unit="%"
              type="number"
              min={0}
              max={100}
              placeholder="ex: 97"
              {...register('pulse_oximetry_value')}
            />
            <Input
              label="Notes"
              {...register('pulse_oximetry_notes')}
            />
          </SectionCard>
        </div>

        {/* Groupe sanguin */}
        <SectionCard title="Groupe sanguin" icon={<Droplet />}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-subtle rounded-tile p-4">
              <RadioGroup
                label="Groupe"
                options={[
                  { value: 'A', label: 'A' },
                  { value: 'B', label: 'B' },
                  { value: 'AB', label: 'AB' },
                  { value: 'O', label: 'O' },
                  { value: 'UNKNOWN', label: 'Non déterminé' },
                ]}
                {...register('blood_group')}
              />
            </div>
            <div className="bg-subtle rounded-tile p-4">
              <RadioGroup
                label="Rhésus"
                options={[
                  { value: 'POS', label: 'Rh+' },
                  { value: 'NEG', label: 'Rh-' },
                  { value: 'UNKNOWN', label: 'Non déterminé' },
                ]}
                {...register('blood_rhesus')}
              />
            </div>
          </div>
        </SectionCard>
      </form>
    </div>
  );
}
