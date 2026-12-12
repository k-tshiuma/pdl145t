import { useAuthStore } from '../../stores/auth.store';
import { LogOut, CloudUpload, Home, Plus, Scale } from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { useOfflineStore } from '../../offline/sync';
import { lockOffline } from '../../offline/session';
import { api } from '../../services/api';

/**
 * TopBar — logos, user and logout, plus the app navigation.
 *
 * The navigation is a single element: a floating bottom bar on phones (active item = orange
 * pill with its label, others = round icons) and inline pills in the top bar from md up.
 * It lists only the pages each role could already open: clinic staff get the dashboard and
 * a new registration, civil registrars their acts to validate; everyone gets Synchronisation.
 */
export function TopBar() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const location = useLocation();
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

  const isRegistrar = user?.roleName === 'CIVIL_REGISTRAR';
  const items = isRegistrar
    ? [{ to: '/registre', label: 'Actes à valider', aria: 'Actes à valider', icon: <Scale /> }]
    : [
        { to: '/', label: 'Accueil', aria: 'Tableau de bord', icon: <Home />, end: true },
        { to: '/births/new', label: 'Nouvel enregistrement', aria: 'Nouvel enregistrement', icon: <Plus /> },
      ];
  // The registration steps have their own bottom dock on phones.
  const inWorkflow = location.pathname === '/births/new';

  const pill = (active: boolean) => clsx(
    'relative flex items-center justify-center gap-2 rounded-pill transition-colors shrink-0',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2',
    '[&_svg]:w-5 [&_svg]:h-5',
    active
      ? 'bg-accent-600 text-white h-12 px-5 shadow-float md:h-11'
      : 'bg-white text-heading border-[1.5px] border-line w-12 h-12 md:w-auto md:h-11 md:px-4 hover:bg-subtle',
  );

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-line">
      <div className="max-w-6xl mx-auto min-h-topbar flex items-center justify-between gap-3 px-4 md:px-6">
        {/* Logo / Titre — retour à l'accueil */}
        <Link to="/" aria-label="Tableau de bord" data-testid="home-link"
              className="flex items-center gap-2 rounded-tile focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2">
          <img src="/drc-flag.svg" alt="Drapeau de la RDC" className="w-9 h-9 rounded-full object-cover object-left ring-2 ring-line" />
          <img src="/logo.png" alt="Logo" className="h-9 object-contain" />
          <h1 className="hidden sm:block">
            <img src="/pdl145t-logo.jpg" alt="PDL-145T" className="h-9 object-contain rounded-lg" />
          </h1>
        </Link>

        {user && (
          <nav
            aria-label="Navigation principale"
            className={clsx(
              'z-40 items-center gap-2',
              'fixed bottom-4 left-1/2 -translate-x-1/2 bg-white rounded-pill p-2 shadow-float border border-line',
              'md:static md:translate-x-0 md:bg-transparent md:shadow-none md:border-0 md:p-0 md:flex',
              inWorkflow ? 'hidden' : 'flex',
            )}
          >
            {items.map((it) => (
              <NavLink key={it.to} to={it.to} end={it.end} aria-label={it.aria}
                       className={({ isActive }) => pill(isActive)}>
                {({ isActive }) => (
                  <>
                    {it.icon}
                    <span className={clsx('text-body-sm font-semibold whitespace-nowrap', isActive ? 'inline' : 'hidden md:inline')}>
                      {it.label}
                    </span>
                  </>
                )}
              </NavLink>
            ))}
            <NavLink to="/sync" aria-label="Synchronisation" data-testid="sync-indicator"
                     className={({ isActive }) => pill(isActive)}>
              {({ isActive }) => (
                <>
                  <CloudUpload />
                  <span className={clsx('text-body-sm font-semibold', isActive ? 'inline' : 'hidden lg:inline')}>Synchronisation</span>
                  {waiting > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[1.25rem] h-5 rounded-full bg-warn-fg text-white text-[0.7rem] font-bold flex items-center justify-center px-1 ring-2 ring-white">
                      {waiting}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          </nav>
        )}

        {/* User info + Logout */}
        {user && (
          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <p className="text-heading text-body-sm font-semibold">{user.username}</p>
              <p className="text-muted text-label-md uppercase">{user.roleName.replace(/_/g, ' ')}</p>
            </div>
            <button
              onClick={handleLogout}
              className="flex items-center justify-center w-11 h-11 rounded-full border-[1.5px] border-line text-heading hover:bg-subtle transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
              aria-label="Se déconnecter"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
