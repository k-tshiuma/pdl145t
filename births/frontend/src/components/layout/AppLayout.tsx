import { Outlet, useLocation } from 'react-router-dom';
import { TopBar } from './TopBar';
import { ConnectivityBanner } from './ConnectivityBanner';
import { Footer } from './Footer';

/**
 * Layout principal avec TopBar et ConnectivityBanner.
 * Le contenu de la page est rendu via React Router <Outlet />.
 * Bottom padding leaves room for the floating phone navigation, or for the step dock.
 */
export function AppLayout() {
  const location = useLocation();
  const isDashboard = location.pathname === '/';

  return (
    <div className="min-h-screen flex flex-col w-full relative">
      <ConnectivityBanner />
      <TopBar />
      <main className={`flex-1 w-full px-4 md:px-6 ${isDashboard ? 'pb-6' : 'pb-28 md:pb-10'}`}>
        <Outlet />
      </main>
      {isDashboard && <Footer bottomSpace />}
    </div>
  );
}
