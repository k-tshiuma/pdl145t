import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './stores/auth.store';
import { AppLayout } from './components/layout/AppLayout';
import { LoginPage } from './pages/login/LoginPage';
import { DashboardPage } from './pages/dashboard/DashboardPage';
import { BirthWorkflowPage } from './pages/births/BirthWorkflowPage';
import { ToolsPage } from './pages/ToolsPage';
import { SyncPage } from './pages/sync/SyncPage';
import { DraftsPage } from './pages/births/DraftsPage';
import { ParentReviewPage } from './pages/parents/ParentReviewPage';
import { VerifyPage } from './pages/verify/VerifyPage';
import { UnlockScreen } from './pages/login/UnlockScreen';
import { RegistryPage } from './pages/registry/RegistryPage';
import { RefusedPage } from './pages/births/RefusedPage';
import { RecordsPage } from './pages/records/RecordsPage';
import { useOfflineStore } from './offline/sync';

/** Clinic staff land on the dashboard; civil registrars on the acts to validate. */
function HomePage() {
  const role = useAuthStore((s) => s.user?.roleName);
  return role === 'CIVIL_REGISTRAR' ? <Navigate to="/registre" replace /> : <DashboardPage />;
}

/**
 * Route protégée — redirige vers /login si non authentifié.
 */
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const unlocked = useOfflineStore((s) => s.key !== null);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  // After a reload the offline key is gone from memory: ask for the password (works offline).
  return unlocked ? <>{children}</> : <UnlockScreen />;
}

/**
 * Composant racine — React Router avec layout authentifié.
 */
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Routes publiques */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/verifier" element={<VerifyPage />} />
        <Route path="/verifier/:id" element={<VerifyPage />} />
        
        {/* Route Outils (Pregnancy App) */}
        <Route path="/tools" element={<ToolsPage />} />

        {/* Routes protégées */}
        <Route
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<HomePage />} />
          <Route path="/registre" element={<RegistryPage />} />
          <Route path="/births/new" element={<BirthWorkflowPage />} />
          <Route path="/sync" element={<SyncPage />} />
          <Route path="/births/drafts" element={<DraftsPage />} />
          <Route path="/births/refused" element={<RefusedPage />} />
          <Route path="/parents/reviews" element={<ParentReviewPage />} />
          <Route path="/records/:kind" element={<RecordsPage />} />
        </Route>

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
