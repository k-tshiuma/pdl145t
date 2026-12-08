import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import { Building2, LogOut, ScrollText, ShieldCheck, Users } from 'lucide-react';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/auth.store';
import { ROLE_LABELS } from '../../types';
import { Footer } from './Footer';

export function AdminLayout() {
  const { me, logout } = useAuthStore();
  const navigate = useNavigate();

  const links = [
    { to: '/clinics', label: 'Centres de santé', icon: Building2, show: true },
    { to: '/staff', label: 'Personnel', icon: Users, show: true },
    { to: '/admins', label: 'Administrateurs', icon: ShieldCheck, show: me?.role !== 'ADMIN' },
    { to: '/audit', label: "Journal d'audit", icon: ScrollText, show: true },
  ];

  const onLogout = async () => {
    await api.post('/auth/logout').catch(() => undefined);
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-page-bg flex flex-col">
      <header className="bg-sovereign-navy text-white sticky top-0 z-30 relative">
        <div className="flex items-center justify-between px-4 md:px-6 py-3 gap-4">
          <div className="flex items-center gap-3">
            <img src="/drc-flag.svg" alt="Drapeau de la RDC" className="w-10 h-10 rounded-full object-cover object-left ring-2 ring-white" />
            <img src="/logo.png" alt="" className="h-10 bg-white rounded px-2 py-0.5" />
            <img src="/pdl145t-logo.jpg" alt="PDL-145T" className="h-10 bg-white rounded px-2 py-0.5" />
            <span className="text-lg text-blue-100">Administration</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right leading-tight">
              <p className="text-sm font-semibold">{me?.username}</p>
              <p className="text-xs text-blue-100">{me ? ROLE_LABELS[me.role] : ''}</p>
            </div>
            <button onClick={onLogout} aria-label="Se déconnecter" className="p-2 rounded hover:bg-white/10">
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
        <nav className="flex gap-1 px-2 md:px-4 overflow-x-auto">
          {links.filter((l) => l.show).map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => clsx(
              'flex items-center gap-2 px-4 py-2.5 text-sm whitespace-nowrap rounded-t-lg',
              isActive ? 'bg-page-bg text-sovereign-navy font-semibold' : 'text-blue-100 hover:text-white')}>
              <Icon className="w-4 h-4" /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="absolute bottom-0 left-0 w-full h-0.5 flex">
          <div className="flex-1 bg-republican-crimson" /><div className="flex-1 bg-golden-yellow" /><div className="flex-1 bg-congo-azure" />
        </div>
      </header>
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 md:px-6 py-6 md:py-8">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
