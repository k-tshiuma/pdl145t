import { QrCode } from 'lucide-react';
import type { Child, ParentFormData } from '../../../types';

const GENDER = (g?: string | null) => (g === 'M' ? 'Masculin' : g === 'F' ? 'Féminin' : 'Non déterminé');
const BIRTH_TYPE: Record<string, string> = {
  SINGLE: 'Naissance unique',
  TWIN: 'Naissance gémellaire',
  TRIPLET: 'Naissance multiple (triplés)',
  OTHER: 'Autre',
};
const dateTime = (v?: string | null) => {
  if (!v) return 'Non renseigné';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString('fr-FR');
};
const name = (p?: { first_names?: string | null; last_name?: string | null; post_names?: string | null } | null) =>
  [p?.first_names, p?.last_name, p?.post_names].filter(Boolean).join(' ');

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="flex items-center gap-2 text-[11px] font-bold tracking-wide text-accent-700 uppercase">
        <span aria-hidden="true" className="w-1 h-3.5 rounded-full bg-accent-400" />
        {title}
      </h4>
      <dl className="border-t border-accent-400/40 pt-1.5 space-y-1">{children}</dl>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,11.5rem)_1fr] max-sm:grid-cols-1 max-sm:gap-0 gap-2 text-[12px] leading-snug">
      <dt className="font-bold text-heading">{label} :</dt>
      <dd className="text-heading break-words">{value}</dd>
    </div>
  );
}

/**
 * Read-only on-screen preview laid out like the pre-registration PDF, from the data kept on
 * the device. The PDF stays the reference document.
 */
export function CertificatePreview({ child, father, mother, fatherUnknown, motherUnknown }: {
  child: Partial<Child> | null;
  father: Partial<ParentFormData> | null;
  mother: Partial<ParentFormData> | null;
  fatherUnknown: boolean;
  motherUnknown: boolean;
}) {
  const today = new Date().toLocaleDateString('fr-FR');
  return (
    <figure className="text-left">
      <div className="bg-white rounded-tile border-2 border-accent-400/60 p-4 sm:p-6 space-y-4 shadow-card" data-testid="certificate-preview">
        {/* En-tête */}
        <div className="flex items-start justify-between gap-3 border-b-2 border-accent-400 pb-3">
          <div className="space-y-1 min-w-0">
            <p className="text-[12px] sm:text-[13px] font-bold text-heading">RÉPUBLIQUE DÉMOCRATIQUE DU CONGO</p>
            <img src="/logo.png" alt="Ministère de la Santé Publique" className="h-9 object-contain" />
            <p className="text-[11px] text-muted">PROGRAMME PDL-145T</p>
          </div>
          <div className="w-16 h-16 shrink-0 rounded-lg border border-dashed border-line-strong flex items-center justify-center text-muted" aria-hidden="true">
            <QrCode className="w-7 h-7" />
          </div>
        </div>

        <div className="text-center space-y-1">
          <p className="text-headline-sm sm:text-headline-md font-extrabold text-heading">ACTE DE NAISSANCE</p>
          <p className="text-[11px] text-warn-fg">- DOCUMENT DE PRÉ-ENREGISTREMENT -</p>
        </div>

        <p className="bg-warn-bg border border-warn-line rounded-lg px-3 py-2 text-[11px] font-bold text-warn-fg">
          (!) Ce document est un pré-enregistrement. Validation officielle par l'officier d'état civil requise.
        </p>

        <div className="flex flex-wrap justify-between gap-2 text-[12px]">
          <span className="font-bold text-heading">N° de dossier : En attente d'attribution</span>
          <span className="text-heading">Date d'émission : {today}</span>
        </div>

        <Section title="IDENTITÉ DE L'ENFANT">
          <Row label="Nom complet" value={name(child)} />
          <Row label="Identifiant système" value={`${child?.system_id ?? 'Non attribué'} (!) Provisoire`} />
          <Row label="Date et heure de naissance" value={dateTime(child?.birth_datetime)} />
          <Row label="Lieu de naissance" value={child?.birth_place || 'Non renseigné'} />
          <Row label="Sexe" value={GENDER(child?.gender)} />
          <Row label="Type de naissance" value={BIRTH_TYPE[child?.birth_type ?? 'SINGLE'] ?? String(child?.birth_type)} />
        </Section>

        <Section title="PÈRE">
          {fatherUnknown ? (
            <Row label="Statut" value="Père inconnu - Raison non précisée (!) À valider" />
          ) : father ? (
            <>
              <Row label="Nom complet" value={name(father)} />
              <Row label="Numéro d'Identité" value={father.nin || 'Non renseigné'} />
              <Row label="Date de naissance" value={father.birth_date || 'Non renseignée'} />
            </>
          ) : (
            <Row label="Statut" value="Informations non disponibles" />
          )}
        </Section>

        <Section title="MÈRE">
          {motherUnknown ? (
            <Row label="Statut" value="Mère inconnue - Raison non précisée (!) À valider" />
          ) : mother ? (
            <>
              <Row label="Nom complet" value={name(mother)} />
              <Row label="Numéro d'Identité" value={mother.nin || 'Non renseigné'} />
              <Row label="Date de naissance" value={mother.birth_date || 'Non renseignée'} />
            </>
          ) : null}
        </Section>
      </div>
      <figcaption className="text-body-sm text-heading/80 mt-2 text-center">
        Aperçu — le centre de santé, la date d'enregistrement et le QR code de vérification figurent sur le PDF.
      </figcaption>
    </figure>
  );
}
