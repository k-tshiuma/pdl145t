import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { clsx } from 'clsx';
import {
  Building2,
  LogOut,
  Menu,
  ScrollText,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/auth.store';
import { ROLE_LABELS } from '../../types';
import { Footer } from './Footer';

export function AdminLayout() {
  const { me, logout } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const links = [
    { to: '/clinics', label: 'Centres de santé', icon: Building2, show: true },
    { to: '/staff', label: 'Personnel', icon: Users, show: true },
    { to: '/admins', label: 'Administrateurs', icon: ShieldCheck, show: me?.role !== 'ADMIN' },
    { to: '/audit', label: "Journal d'audit", icon: ScrollText, show: true },
  ];

  const visibleLinks = links.filter((l) => l.show);
  const currentLink = visibleLinks.find((l) => location.pathname.startsWith(l.to)) ?? visibleLinks[0];

  const onLogout = async () => {
    await api.post('/auth/logout').catch(() => undefined);
    logout();
    navigate('/login');
  };

  const sidebarContent = (
    <aside className="w-[264px] shrink-0 bg-[#06485A] text-white flex flex-col h-full select-none shadow-lg">
      {/* Institutional Brand Header (matching Statistics app) */}
      <div className="px-5 pt-5 pb-4 border-b border-white/15 bg-[#043644]/55">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/drc-flag.svg"
              alt="Drapeau de la RDC"
              className="w-8 h-8 rounded-full object-cover object-left border border-white/30 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[13px] font-bold leading-tight tracking-tight text-white truncate">
                PDL-145T • RDC
              </p>
              <p className="text-[10.5px] text-white/75 truncate">
                Console d'Administration
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-md text-white/80 hover:bg-[#0B647A] cursor-pointer"
            aria-label="Fermer le menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Navigation Links (Deep Teal default, Medium Blue #0879B9 active, Lighter Teal #0B647A hover) */}
      <div className="px-4 pt-4 pb-3 flex-1 overflow-y-auto">
        <p className="px-2 text-[10px] font-semibold uppercase tracking-widest text-white/60 mb-2">
          Gestion du Système
        </p>
        <nav className="space-y-1">
          {visibleLinks.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                clsx(
                  'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors',
                  isActive
                    ? 'bg-[#0879B9] text-white shadow-sm'
                    : 'bg-[#06485A] text-white/90 hover:bg-[#0B647A]'
                )
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </nav>

        {/* Session & Scope Info Panel (Reference Image 2 sidebar bottom metrics feel) */}
        <div className="mt-6 pt-4 border-t border-white/15 px-2 space-y-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-white/60">
            Session active
          </p>
          <div className="rounded-lg bg-[#043644]/70 border border-white/15 p-3 space-y-1.5 text-[11.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/70">Rôle</span>
              <span className="font-semibold text-white truncate">
                {me ? ROLE_LABELS[me.role] : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/70">Périmètre</span>
              <span className="font-semibold text-[#7DD3FC]">
                {me?.national ? 'National (RDC)' : 'Zone dédiée'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* User Profile & Logout Footer */}
      <div className="px-4 py-3 border-t border-white/15 bg-[#043644]/75 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[#0879B9] text-white flex items-center justify-center font-bold text-xs shrink-0">
            {(me?.username || 'A').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-white truncate">{me?.username}</p>
            <p className="text-[10px] text-white/65 uppercase truncate">
              {me ? ROLE_LABELS[me.role] : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          aria-label="Se déconnecter"
          title="Se déconnecter"
          className="p-2 rounded-md text-white/80 hover:text-white hover:bg-[#0B647A] transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );

  return (
    <div className="h-screen w-full flex overflow-hidden bg-[#E9EAF7]">
      {/* Desktop Fixed Deep Teal Sidebar */}
      <div className="hidden lg:block h-full shrink-0">{sidebarContent}</div>

      {/* Mobile / Tablet Slide-Over Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#043644]/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Right Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Clean White Top Utility Bar (matching Statistics app) */}
        <header className="bg-white border-b border-[#D5D8EC] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg bg-[#06485A] hover:bg-[#0B647A] text-white cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="hidden sm:flex items-center gap-2">
              <img src="/logo.png" alt="" className="h-8 object-contain" />
              <img src="/pdl145t-logo.jpg" alt="PDL-145T" className="h-8 object-contain rounded" />
            </div>

            <div className="h-6 w-px bg-[#D5D8EC] hidden sm:block" />

            <div className="min-w-0">
              <p className="text-[13.5px] font-bold text-[#06485A] leading-tight truncate">
                {currentLink?.label ?? 'Administration'}
              </p>
              <p className="text-[11px] text-[#5A647A] truncate">
                République Démocratique du Congo • Système Central BCS
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#06485A] bg-[#E9EAF7] px-2.5 py-1.5 rounded-md border border-[#D5D8EC]">
              <span className="w-2 h-2 rounded-full bg-[#0F766E]" />
              En ligne • {me?.national ? 'National' : 'Zone assignée'}
            </span>
            <span className="inline-flex items-center text-[11.5px] font-semibold text-[#4A1D6B] bg-[#F3EBF7] px-2.5 py-1.5 rounded-md border border-[#DFC9EB]">
              {me ? ROLE_LABELS[me.role] : ''}
            </span>
          </div>
        </header>

        {/* Scrollable Pale Lavender Content Workspace */}
        <main className="flex-1 overflow-y-auto bg-[#E9EAF7] flex flex-col">
          <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
            <Outlet />
          </div>
          <Footer />
        </main>
      </div>
    </div>
  );
}
