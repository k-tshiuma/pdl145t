/** French labels shared by the records list and details. */

export const GENDER: Record<string, string> = { M: 'Masculin', F: 'Féminin', INDETERMINE: 'Indéterminé' };
export const BIRTH_TYPE: Record<string, string> = { SINGLE: 'Unique', TWIN: 'Jumeaux', TRIPLET: 'Triplés', OTHER: 'Autre' };
export const CIVIL_STATUS: Record<string, string> = { marie: 'Marié(e)', celibataire: 'Célibataire', divorce: 'Divorcé(e)', veuf: 'Veuf/Veuve' };
export const VACCINE: Record<string, string> = { HEPATITIS_B: 'Hépatite B', BCG: 'BCG' };
export const CARE: Record<string, string> = { VITAMIN_K: 'Vitamine K', OPHTHALMIC_OINTMENT: 'Pommade ophtalmique' };

export type ActState = 'PRE_REGISTRATION' | 'VALIDATED' | 'REFUSED' | 'CANCELLED' | null;

/** Chip for a birth / its act. Legal states keep their own colours, never the accent. */
export function actChip(act: ActState, birthStatus?: string): { tone: 'warn' | 'ok' | 'danger' | 'neutral'; label: string } {
  if (birthStatus === 'DRAFT') return { tone: 'warn', label: 'En attente de confirmation' };
  if (act === 'VALIDATED') return { tone: 'ok', label: 'Validé' };
  if (act === 'REFUSED') return { tone: 'danger', label: 'Refusé' };
  if (act === 'CANCELLED') return { tone: 'neutral', label: 'Annulé' };
  if (act === 'PRE_REGISTRATION') return { tone: 'warn', label: 'Pré-enregistrement' };
  return { tone: 'neutral', label: 'Sans acte' };
}

/** "2026-12-12T08:30" (clinic wall time, as entered) → "12/12/2026 08:30". */
export function wallTime(v?: string | null) {
  if (!v) return '—';
  const [d, t] = v.split('T');
  return `${d.split('-').reverse().join('/')}${t ? ` ${t.slice(0, 5)}` : ''}`;
}

/** A moment (timestamptz) in this device's time. */
export function moment(v?: string | null) {
  return v ? new Date(v).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
}

export const fullName = (p?: { first_names?: string | null; last_name?: string | null; post_names?: string | null } | null) =>
  [p?.first_names, p?.last_name, p?.post_names].filter(Boolean).join(' ') || '—';
