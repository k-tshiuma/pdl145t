import {
  LayoutDashboard,
  TrendingUp,
  Map as MapIcon,
  RotateCcw,
  LogOut,
  X,
  FileText,
  Download,
} from 'lucide-react';
import type { GeoProvince, GeoTerritory } from '../services/api';

export type DashboardTab = 'overview' | 'trends' | 'geography';

const fmt = new Intl.NumberFormat('fr-FR');

interface SidebarProps {
  activeTab: DashboardTab;
  onChangeTab: (tab: DashboardTab) => void;
  provinces: GeoProvince[];
  availableTerritories: GeoTerritory[];
  selectedProvince: string;
  selectedTerritory: string;
  onChangeProvince: (val: string) => void;
  onChangeTerritory: (val: string) => void;
  minYearBound: number | null;
  maxYearBound: number | null;
  yearFrom: number | null;
  yearTo: number | null;
  onChangeYearFrom: (val: number | null) => void;
  onChangeYearTo: (val: number | null) => void;
  onResetFilters: () => void;
  hasActiveFilters: boolean;
  isProvinceLocked: boolean;
  isAreaLocked: boolean;
  totalPopulation: number;
  periodBirths: number;
  childrenSharePct: number;
  latestYoyPct: number | null;
  scopeLabel: string;
  user: any;
  onLogout: () => void;
  onExportPDF: () => void;
  onExportCSV: () => void;
  exportingPdf: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export default function Sidebar({
  activeTab,
  onChangeTab,
  provinces,
  availableTerritories,
  selectedProvince,
  selectedTerritory,
  onChangeProvince,
  onChangeTerritory,
  minYearBound,
  maxYearBound,
  yearFrom,
  yearTo,
  onChangeYearFrom,
  onChangeYearTo,
  onResetFilters,
  hasActiveFilters,
  isProvinceLocked,
  isAreaLocked,
  totalPopulation,
  periodBirths,
  childrenSharePct,
  latestYoyPct,
  scopeLabel,
  user,
  onLogout,
  onExportPDF,
  onExportCSV,
  exportingPdf,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const yearOptions: number[] = [];
  if (minYearBound != null && maxYearBound != null && maxYearBound >= minYearBound) {
    for (let y = minYearBound; y <= maxYearBound; y++) {
      yearOptions.push(y);
    }
  }

  const navItems: { id: DashboardTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: "Vue d'ensemble", icon: <LayoutDashboard size={16} /> },
    { id: 'trends', label: 'Tendances & Âges', icon: <TrendingUp size={16} /> },
    { id: 'geography', label: 'Territoires & Centres', icon: <MapIcon size={16} /> },
  ];

  const effectiveFrom = yearFrom ?? minYearBound ?? 2008;
  const effectiveTo = yearTo ?? maxYearBound ?? new Date().getFullYear();

  const content = (
    <aside className="w-[268px] shrink-0 bg-[#06485A] text-white flex flex-col h-full select-none shadow-lg">
      {/* Reference Image 2 top-left institutional header block */}
      <div className="px-5 pt-5 pb-4 border-b border-white/15 bg-[#043644]/55">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/drc-flag.svg"
              alt="Drapeau RDC"
              className="w-8 h-8 rounded-full object-cover object-left border border-white/30 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[13px] font-bold leading-tight tracking-tight text-white truncate">
                PDL-145T • RDC
              </p>
              <p className="text-[10.5px] text-white/75 truncate">
                Statistiques Démographiques
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-md text-white/80 hover:bg-[#0B647A] cursor-pointer"
            aria-label="Fermer le menu"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Navigation Menu (Deep Teal default, Medium Blue #0879B9 active, Lighter Teal #0B647A hover) */}
      <div className="px-4 pt-4 pb-3 border-b border-white/15">
        <p className="px-2 text-[10px] font-semibold uppercase tracking-widest text-white/60 mb-2">
          Navigation
        </p>
        <nav className="space-y-1">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onChangeTab(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#0879B9] text-white shadow-xs'
                    : 'bg-[#06485A] text-white/90 hover:bg-[#0B647A]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Filters Panel (Reference Image 2 left-column style controls) */}
      <div className="px-5 py-4 space-y-4 overflow-y-auto flex-1">
        <div className="flex items-center justify-between">
          <p className="text-[10.5px] font-semibold uppercase tracking-widest text-white/70">
            Filtres territoriaux
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7DD3FC] hover:text-white transition-colors cursor-pointer"
            >
              <RotateCcw size={12} /> Réinitialiser
            </button>
          )}
        </div>

        {/* Province select */}
        <div>
          <label className="block text-[12px] font-medium text-white/90 mb-1.5">
            Province ({provinces.length})
          </label>
          <select
            value={selectedProvince}
            onChange={(e) => onChangeProvince(e.target.value)}
            disabled={isProvinceLocked}
            className="w-full bg-[#043644] text-white border border-white/30 rounded-md px-3 py-2 text-[13px] focus:outline-none focus:border-[#0879B9] focus:ring-1 focus:ring-[#0879B9] disabled:opacity-65 cursor-pointer"
          >
            {!isProvinceLocked && <option value="">Toutes les provinces (RDC)</option>}
            {provinces.map((p) => (
              <option key={p.id} value={p.id} className="bg-[#06485A] text-white">
                {p.province_name}
              </option>
            ))}
          </select>
        </div>

        {/* Territory / City select */}
        <div>
          <label className="block text-[12px] font-medium text-white/90 mb-1.5">
            Territoire / Ville ({availableTerritories.length})
          </label>
          <select
            value={selectedTerritory}
            onChange={(e) => onChangeTerritory(e.target.value)}
            disabled={isAreaLocked || (!selectedProvince && !isProvinceLocked)}
            className="w-full bg-[#043644] text-white border border-white/30 rounded-md px-3 py-2 text-[13px] focus:outline-none focus:border-[#0879B9] focus:ring-1 focus:ring-[#0879B9] disabled:opacity-50 cursor-pointer"
          >
            {!isAreaLocked && <option value="">Tous les territoires</option>}
            {availableTerritories.map((t) => (
              <option key={t.id} value={t.id} className="bg-[#06485A] text-white">
                {t.kind === 'CITY' ? `${t.name} (ville)` : t.name}
              </option>
            ))}
          </select>
        </div>

        {/* Year Range filter (Reference Image 2 Year [2018] [2024] + slider) */}
        {yearOptions.length > 1 && (
          <div>
            <label className="block text-[12px] font-medium text-white/90 mb-1.5">
              Période des naissances
            </label>
            <div className="grid grid-cols-2 gap-2 mb-2.5">
              <select
                aria-label="Année de début"
                value={effectiveFrom}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  onChangeYearFrom(v);
                  if (v > effectiveTo) onChangeYearTo(v);
                }}
                className="bg-[#043644] text-white border border-white/30 rounded-md px-2.5 py-1.5 text-[12.5px] focus:outline-none focus:border-[#0879B9] cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y} className="bg-[#06485A] text-white">
                    {y}
                  </option>
                ))}
              </select>
              <select
                aria-label="Année de fin"
                value={effectiveTo}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  onChangeYearTo(v);
                  if (v < effectiveFrom) onChangeYearFrom(v);
                }}
                className="bg-[#043644] text-white border border-white/30 rounded-md px-2.5 py-1.5 text-[12.5px] focus:outline-none focus:border-[#0879B9] cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y} className="bg-[#06485A] text-white">
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="range"
              min={minYearBound ?? 2008}
              max={maxYearBound ?? new Date().getFullYear()}
              value={effectiveTo}
              onChange={(e) => {
                const v = Number(e.target.value);
                onChangeYearTo(v);
                if (v < effectiveFrom) onChangeYearFrom(v);
              }}
              className="w-full pdl-slider"
              title={`Jusqu'en ${effectiveTo}`}
            />
            <div className="flex justify-between text-[10px] text-white/60 mt-1 tabular-nums">
              <span>{minYearBound}</span>
              <span>{maxYearBound}</span>
            </div>
          </div>
        )}

        {/* Sidebar Quick Exports (also available in top bar / ribbon) */}
        <div className="pt-2 border-t border-white/15 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-white/60">
            Rapports & Exports
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onExportPDF}
              disabled={exportingPdf}
              className="flex items-center justify-center gap-1.5 bg-[#0879B9] hover:bg-[#0B647A] text-white text-[12px] font-semibold py-2 px-2.5 rounded-md transition-colors disabled:opacity-60 cursor-pointer"
            >
              <FileText size={14} />
              <span>{exportingPdf ? 'PDF…' : 'PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onExportCSV}
              className="flex items-center justify-center gap-1.5 bg-[#0B647A] hover:bg-[#0879B9] text-white text-[12px] font-semibold py-2 px-2.5 rounded-md transition-colors cursor-pointer"
            >
              <Download size={14} />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Live Demographic Summary Block (Reference Image 2 bottom-left stats panel) */}
        <div className="pt-4 border-t border-white/15 text-center space-y-3">
          <div>
            <p className="text-[11px] text-white/75 leading-snug">
              Population enregistrée ({scopeLabel})
            </p>
            <p className="text-[24px] font-extrabold text-white tracking-tight mt-0.5 tabular-nums">
              {fmt.format(totalPopulation)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
            <div>
              <p className="text-[15px] font-bold text-white tabular-nums">{fmt.format(periodBirths)}</p>
              <p className="text-[10.5px] text-white/70">Naissances</p>
            </div>
            <div>
              <p className="text-[15px] font-bold text-white tabular-nums">
                {latestYoyPct !== null
                  ? `${latestYoyPct > 0 ? '+' : ''}${latestYoyPct.toFixed(1)}%`
                  : `${childrenSharePct.toFixed(1)}%`}
              </p>
              <p className="text-[10.5px] text-white/70">
                {latestYoyPct !== null ? 'Var. annuelle' : 'Part enfants'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* User & Logout Footer */}
      <div className="px-4 py-3 border-t border-white/15 bg-[#043644]/75 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[#0879B9] text-white flex items-center justify-center font-bold text-xs shrink-0">
            {(user?.firstName || user?.username || 'U').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-white truncate">
              {user?.firstName || user?.username || 'Utilisateur'}
            </p>
            <p className="text-[10px] text-white/65 uppercase truncate">{user?.role || 'ADMIN'}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          title="Déconnexion"
          className="p-2 rounded-md text-white/80 hover:text-white hover:bg-[#0B647A] transition-colors cursor-pointer"
        >
          <LogOut size={16} />
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop fixed left sidebar */}
      <div className="hidden lg:block h-full shrink-0">{content}</div>

      {/* Mobile / Tablet slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[2000] lg:hidden flex">
          <div className="fixed inset-0 bg-[#043644]/60 backdrop-blur-[1px]" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
