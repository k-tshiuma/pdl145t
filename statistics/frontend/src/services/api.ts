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

export const fetchGeo = async () => {
  const response = await axios.get(`${API_URL}/stats/geo`);
  return response.data;
};

export const fetchPyramid = async (province_id?: string, territory_id?: string) => {
  const params = { province_id, territory_id };
  const response = await axios.get(`${API_URL}/stats/pyramid`, { params });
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
  link.setAttribute('download', 'statistiques.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};
