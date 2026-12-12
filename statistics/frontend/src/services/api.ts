import axios from 'axios';

// Same origin by default: the Vite proxy (and the reverse proxy in production) sends
// /api/auth to the login service and /api/stats to the Statistics service.
const API_URL = import.meta.env.VITE_API_URL ?? '/api';

axios.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// On an expired access token, renew it once through the refresh cookie, then retry.
axios.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && original && !original._retry && !original.url?.includes('/auth/')) {
      original._retry = true;
      try {
        const { data } = await axios.post(`${API_URL}/auth/refresh`, null, { withCredentials: true });
        localStorage.setItem('token', data.data.accessToken);
        original.headers.Authorization = `Bearer ${data.data.accessToken}`;
        return axios(original);
      } catch {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.location.href = '/';
      }
    }
    return Promise.reject(error);
  }
);

export interface GeoProvince {
  id: string;
  province_name: string;
  code: string;
}

export interface GeoTerritory {
  id: string;
  name: string;
  kind: 'TERRITORY' | 'CITY';
  province_id: string;
}

export interface GeoResponse {
  provinces: GeoProvince[];
  territoires: GeoTerritory[];
  scope?: {
    province_id: string | null;
    area_id: string | null;
  };
}

export interface AreaStatRow {
  area_id: string;
  area_name: string;
  area_kind: 'TERRITORY' | 'CITY';
  province_id: string;
  province_name: string;
  hommes: number;
  femmes: number;
  parents: number;
  enfants: number;
  garcons: number;
  filles: number;
  population: number;
  active_clinics: number;
  clinics_count: number;
}

export interface ClinicStatRow {
  clinic_id: string;
  clinic_name: string;
  area_id: string;
  area_name: string;
  province_name: string;
  births: number;
  boys: number;
  girls: number;
}

export interface YearlyBirthRow {
  year: number;
  total: number;
  boys: number;
  girls: number;
  single: number;
  multiple: number;
  yoy_growth_pct: number | null;
}

export interface MonthlyTrendRow {
  month: string;
  total: number;
  boys: number;
  girls: number;
}

export interface AnalyticsResponse {
  kpi: {
    population_totale: number;
    hommes: number;
    femmes: number;
    enfants: number;
    naissances_periode: number;
    garcons: number;
    filles: number;
    naissances_simples: number;
    naissances_multiples: number;
  };
  year_bounds: {
    min_year: number | null;
    max_year: number | null;
  };
  summary: {
    active_provinces: number;
    active_areas: number;
    total_areas: number;
    active_clinics: number;
    total_clinics: number;
    smallest_area: AreaStatRow | null;
    largest_area: AreaStatRow | null;
    latest_year: number | null;
    latest_year_births: number;
    prev_year_births: number;
    latest_yoy_pct: number | null;
  };
  composition_donut: { name: string; value: number; key: string }[];
  area_kind_donut: { name: string; value: number; births: number }[];
  birth_types: { key: string; name: string; count: number }[];
  births_by_year: YearlyBirthRow[];
  comparative: {
    unit: 'area' | 'clinic';
    years: number[];
    rows: Record<string, any>[];
  };
  area_table: AreaStatRow[];
  clinic_table: ClinicStatRow[];
  monthly_trend: MonthlyTrendRow[];
}

export interface PyramidRow {
  ageGroup: string;
  male: number;
  female: number;
  maleRaw: number;
}

/** Message from an API error ({success: false, error: {code, message}}). */
export const errorMessage = (err: any, fallback = 'Erreur de connexion'): string =>
  err?.response?.data?.error?.message ?? err?.message ?? fallback;

export const login = async (username: string, password: string) => {
  const { data } = await axios.post(`${API_URL}/auth/login`, { username, password });
  if (data.data.passwordChangeRequired) {
    throw new Error("Mot de passe provisoire : changez-le d'abord (application des naissances ou d'administration).");
  }
  const { accessToken, user } = data.data;
  // Admins, auditors and doctors (decision 0003); the API enforces the same rule.
  if (user.accountType !== 'ADMIN' && user.roleName !== 'DOCTOR') {
    await axios.post(`${API_URL}/auth/logout`).catch(() => undefined);
    throw new Error('Les statistiques sont réservées aux administrateurs, auditeurs et médecins.');
  }
  localStorage.setItem('token', accessToken);
  localStorage.setItem('user', JSON.stringify({ ...user, role: user.roleName }));
  return data.data;
};

export const logout = async () => {
  await axios.post(`${API_URL}/auth/logout`).catch(() => undefined);
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/';
};

export const fetchKPIs = async (province_id?: string, territory_id?: string) => {
  const params = { province_id, territory_id };
  const response = await axios.get(`${API_URL}/stats/kpi`, { params });
  return response.data;
};

export const fetchGeo = async (): Promise<GeoResponse> => {
  const response = await axios.get(`${API_URL}/stats/geo`);
  return response.data;
};

export const fetchPyramid = async (province_id?: string, territory_id?: string): Promise<PyramidRow[]> => {
  const params = { province_id, territory_id };
  const response = await axios.get(`${API_URL}/stats/pyramid`, { params });
  return response.data;
};

export const fetchAnalytics = async (
  province_id?: string,
  territory_id?: string,
  year_from?: number | null,
  year_to?: number | null
): Promise<AnalyticsResponse> => {
  const params: Record<string, any> = {};
  if (province_id) params.province_id = province_id;
  if (territory_id) params.territory_id = territory_id;
  if (year_from != null) params.year_from = year_from;
  if (year_to != null) params.year_to = year_to;
  const response = await axios.get(`${API_URL}/stats/analytics`, { params });
  return response.data;
};

export const fetchMapData = async () => {
  const response = await axios.get(`${API_URL}/stats/map`);
  return response.data;
};

/** Registered population per territory, keyed by OCHA p-code (territory map). */
export const fetchTerritoryMap = async () => {
  const response = await axios.get(`${API_URL}/stats/map/territories`);
  return response.data;
};

export const downloadCSV = async (province_id?: string, territory_id?: string) => {
  const params = { province_id, territory_id, format: 'csv' };
  const response = await axios.get(`${API_URL}/stats/export`, { params, responseType: 'blob' });
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  const today = new Date().toISOString().slice(0, 10);
  link.setAttribute('download', `statistiques_demographiques_${today}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
};
