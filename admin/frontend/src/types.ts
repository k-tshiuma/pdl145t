export type AdminRole = 'SUPER_ADMIN' | 'ADMIN' | 'AUDITOR';
export type StaffCategory = 'DOCTOR' | 'NURSE' | 'MAID' | 'CIVIL_REGISTRAR';
export type Status = 'ACTIVE' | 'INACTIVE';

export interface ApiError {
  success: false;
  error: { code: string; message: string };
}

export interface Paged<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AuthUser {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  roleName: string;
  accountType: 'ADMIN' | 'STAFF';
  provinceId: string | null;
  territoryId: string | null;
}

export interface LoginResponse {
  accessToken?: string;
  passwordChangeRequired?: boolean;
  user: AuthUser;
}

export interface Me {
  id: string;
  username: string;
  role: AdminRole;
  scopeProvinceId: string | null;
  scopeAreaId: string | null;
  national: boolean;
}

export interface Province { id: string; name: string; code: string }
export interface Area { id: string; name: string; kind: 'TERRITORY' | 'CITY'; province_id: string }

export interface Clinic {
  id: string;
  name: string;
  code: string | null;
  status: Status;
  address: string | null;
  email: string | null;
  phone: string | null;
  director_name: string | null;
  timezone: 'Africa/Kinshasa' | 'Africa/Lubumbashi';
  latitude: number | null;
  longitude: number | null;
  area_id: string;
  area_name: string;
  area_kind: 'TERRITORY' | 'CITY';
  province_id: string;
  province_name: string;
  staff_count: number;
}

export interface Assignment {
  id: string;
  clinic_id: string | null;
  clinic_name: string | null;
  area_id: string | null;
  area_name: string | null;
  starts_on: string;
  ends_on: string | null;
}

export interface Staff {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  post_name: string | null;
  national_id: string | null;
  service_number: string | null;
  category: StaffCategory;
  status: Status;
  email: string | null;
  phone: string | null;
  current_address: string | null;
  origin_address: string | null;
  employment_start_date: string | null;
  must_change_password: boolean;
  locked: boolean;
  last_login: string | null;
  clinic_id: string | null;
  clinic_name: string | null;
  area_id: string | null;
  area_name: string | null;
  assignments?: Assignment[];
}

export interface Admin {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  post_name: string | null;
  national_id: string | null;
  service_number: string | null;
  role: AdminRole;
  status: Status;
  email: string | null;
  phone: string | null;
  address: string | null;
  scope_province_id: string | null;
  scope_province_name: string | null;
  scope_area_id: string | null;
  scope_area_name: string | null;
  must_change_password: boolean;
  locked: boolean;
  last_login: string | null;
}

export interface AuditEvent {
  id: number;
  seq: number;
  occurred_at: string;
  service: string;
  actor_type: string;
  actor_id: string | null;
  actor_username: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  result: 'SUCCESS' | 'FAILURE' | 'PARTIAL';
  error_message: string | null;
  ip_address: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
}

export const CATEGORY_LABELS: Record<StaffCategory, string> = {
  DOCTOR: 'Médecin',
  NURSE: 'Infirmier·ère',
  MAID: 'Aide-soignant·e',
  CIVIL_REGISTRAR: "Officier d'état civil",
};

export const ROLE_LABELS: Record<AdminRole, string> = {
  SUPER_ADMIN: 'Super administrateur',
  ADMIN: 'Administrateur',
  AUDITOR: 'Auditeur',
};
