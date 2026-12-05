import { RoleName, RolePermissions } from '../models';

const NONE: RolePermissions = {
  births: { draft: false, confirm: false, read: false },
  parents: { create: false, read: false, update: false },
  certificates: { download: false },
};

const CLINICIAN: RolePermissions = {
  births: { draft: true, confirm: true, read: true },
  parents: { create: true, read: true, update: true },
  certificates: { download: true },
};

/**
 * Births permissions per role (decision 0001).
 *
 * - Doctors and nurses register births end to end in their own clinic.
 * - Maids may start and edit drafts; a doctor or nurse confirms them and issues the certificate.
 * - Civil registrars, admins and auditors get their tools in later phases; Births refuses them.
 *
 * ⚠️ PROVISOIRE — still to be validated with the ministries (Health, Interior, Justice).
 */
export const ROLE_PERMISSIONS: Record<RoleName, RolePermissions> = {
  DOCTOR: CLINICIAN,
  NURSE: CLINICIAN,
  MAID: {
    births: { draft: true, confirm: false, read: true },
    parents: { create: true, read: true, update: true },
    certificates: { download: false },
  },
  CIVIL_REGISTRAR: NONE,
  SUPER_ADMIN: NONE,
  ADMIN: NONE,
  AUDITOR: NONE,
};

export function hasPermission(
  roleName: RoleName,
  category: keyof RolePermissions,
  action: string
): boolean {
  const perms = ROLE_PERMISSIONS[roleName];
  if (!perms) return false;
  return (perms[category] as Record<string, boolean>)[action] === true;
}
