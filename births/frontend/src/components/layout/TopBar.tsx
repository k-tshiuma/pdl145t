import { useAuthStore } from '../../stores/auth.store';
import { LogOut, CloudUpload } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useOfflineStore } from '../../offline/sync';
import { lockOffline } from '../../offline/session';
import { api } from '../../services/api';

/**
 * TopBar — Barre de navigation supérieure
 * Min height: 64px (DESIGN.md topbar token)
 * Fond: Sovereign Navy (#0C2340)
 */
export function TopBar() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const waiting = useOfflineStore((s) => s.pending + s.rejected);

  const handleLogout = async () => {
    if (waiting > 0 && !confirm(
      `${waiting} enregistrement(s) n'ont pas encore été envoyés. Ils restent chiffrés sur cet appareil `
      + 'et seront envoyés à votre prochaine connexion. Se déconnecter ?')) return;
    // Revoke the refresh token on the server; log out locally even if that fails.
    await api.post('/auth/logout').catch(() => undefined);
    lockOffline();
    logout();
    navigate('/login');
  };

  return (
    <header className="bg-sovereign-navy min-h-topbar flex items-center justify-between px-4 md:px-6 shadow-sm z-20 sticky top-0">
      {/* Tricolor border */}
      <div className="absolute bottom-0 left-0 w-full h-1 flex">
        <div className="flex-1 bg-republican-crimson"></div>
        <div className="flex-1 bg-golden-yellow"></div>
        <div className="flex-1 bg-congo-azure"></div>
      </div>

      {/* Logo / Titre — retour à l'accueil */}
      <Link to="/" aria-label="Tableau de bord" data-testid="home-link" className="flex items-center gap-3">
        <img src="/drc-flag.svg" alt="Drapeau de la RDC" className="w-10 h-10 rounded-full object-cover object-left ring-2 ring-white" />
        <img src="/logo.png" alt="Logo" className="h-10 object-contain bg-white rounded-md px-2" />
        <h1 className="hidden sm:block">
          <img src="/pdl145t-logo.jpg" alt="PDL-145T" className="h-10 object-contain bg-white rounded-md px-2" />
        </h1>
      </Link>

      {/* User info + Logout */}
      {user && (
        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <p className="text-white text-body-sm font-medium">{user.username}</p>
            <p className="text-blue-100 text-label-md uppercase">{user.roleName.replace(/_/g, ' ')}</p>
          </div>

          <Link to="/sync" aria-label="Synchronisation" data-testid="sync-indicator"
                className="relative flex items-center p-2 rounded-full text-white hover:bg-white/20 transition-colors">
            <CloudUpload className="w-5 h-5" />
            {waiting > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[1.1rem] h-[1.1rem] rounded-full bg-golden-yellow text-ink text-[0.65rem] font-bold flex items-center justify-center px-1">
                {waiting}
              </span>
            )}
          </Link>

          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 p-2 rounded-full text-white hover:bg-white/20 transition-colors"
            aria-label="Se déconnecter"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      )}
    </header>
  );
}
