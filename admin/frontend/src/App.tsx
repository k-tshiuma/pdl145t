import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { api } from './services/api';
import { useAuthStore } from './stores/auth.store';
import { AdminLayout } from './components/layout/AdminLayout';
import { LoginPage } from './pages/LoginPage';
import { ClinicsPage } from './pages/ClinicsPage';
import { StaffPage } from './pages/StaffPage';
import { AdminsPage } from './pages/AdminsPage';
import { AuditPage } from './pages/AuditPage';

function RequireAdmin({ children }: { children: JSX.Element }) {
  const { accessToken, me, setMe } = useAuthStore();

  // Re-read role and scope on load: they may have changed since the last visit.
  useEffect(() => {
    if (accessToken) api.get('/admin/me').then(({ data }) => setMe(data.data)).catch(() => undefined);
  }, [accessToken, setMe]);

  if (!accessToken || !me) return <Navigate to="/login" replace />;
  return children;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route path="/" element={<Navigate to="/clinics" replace />} />
          <Route path="/clinics" element={<ClinicsPage />} />
          <Route path="/staff" element={<StaffPage />} />
          <Route path="/admins" element={<AdminsPage />} />
          <Route path="/audit" element={<AuditPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
