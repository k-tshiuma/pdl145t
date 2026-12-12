import { useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchAnalytics,
  fetchGeo,
  fetchPyramid,
  fetchTerritoryMap,
  downloadCSV,
  type AnalyticsResponse,
  type GeoResponse,
  type PyramidRow,
} from '../services/api';
import {
  Download,
  FileText,
  MapPin,
  Menu,
  Users,
  Activity,
  Building2,
  Calendar,
  Search,
} from 'lucide-react';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import Sidebar, { type DashboardTab } from './Sidebar';
import DonutCard from './DonutCard';
import ComparativeLineChart from './ComparativeLineChart';
import RankedBarTable from './RankedBarTable';
import GrowthBarChart from './GrowthBarChart';
import AgePyramid from './AgePyramid';
import MapRDC, { type TerritoryStat } from './MapRDC';
import MonthlyComboChart from './MonthlyComboChart';

const fmt = new Intl.NumberFormat('fr-FR');

interface DashboardProps {
  user: any;
  onLogout: () => void;
}

export default function Dashboard({ user, onLogout }: DashboardProps) {
  const [geo, setGeo] = useState<GeoResponse>({ provinces: [], territoires: [] });
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [pyramidData, setPyramidData] = useState<PyramidRow[]>([]);
  const [mapData, setMapData] = useState<TerritoryStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Navigation & responsive sidebar state
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Filters
  const [selectedProvince, setSelectedProvince] = useState('');
  const [selectedTerritory, setSelectedTerritory] = useState('');
  const [yearFrom, setYearFrom] = useState<number | null>(null);
  const [yearTo, setYearTo] = useState<number | null>(null);

  // Secondary donut view mode
  const [donut2Mode, setDonut2Mode] = useState<'zones' | 'milieu' | 'types'>('zones');

  // Geography tab search
  const [tableSearch, setTableSearch] = useState('');

  // Export states
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const dashboardRef = useRef<HTMLDivElement>(null);

  // RBAC scope locks (preserved from backend scope)
  const isAreaLocked = Boolean(geo.scope?.area_id);
  const isProvinceLocked = Boolean(geo.scope?.province_id || geo.scope?.area_id);

  const availableTerritories = useMemo(() => {
    if (selectedProvince) {
      return geo.territoires.filter((t) => t.province_id === selectedProvince);
    }
    return geo.territoires;
  }, [geo.territoires, selectedProvince]);

  // Scope names for titles and breadcrumbs
  const scopeArea = geo.territoires.find((t) => t.id === geo.scope?.area_id);
  const scopeProvince = geo.provinces.find(
    (p) => p.id === (geo.scope?.province_id ?? scopeArea?.province_id)
  );
  const zoneName = scopeArea
    ? `${scopeArea.name} (${scopeProvince?.province_name})`
    : scopeProvince?.province_name;

  const activeProvinceObj = geo.provinces.find((p) => p.id === selectedProvince);
  const activeTerritoryObj = geo.territoires.find((t) => t.id === selectedTerritory);
  const activeScopeLabel = activeTerritoryObj
    ? `${activeTerritoryObj.name}`
    : activeProvinceObj
      ? activeProvinceObj.province_name
      : zoneName ?? 'National (RDC)';

  // Initial geo & map load
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [geoData, mapStats] = await Promise.all([fetchGeo(), fetchTerritoryMap()]);
        if (!active) return;
        setGeo(geoData);
        setMapData(mapStats);
        if (geoData.scope?.province_id) {
          setSelectedProvince(geoData.scope.province_id);
        }
        if (geoData.scope?.area_id) {
          setSelectedTerritory(geoData.scope.area_id);
        }
      } catch (err) {
        console.error('Erreur lors du chargement géographique', err);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  // Load analytics & age pyramid whenever filters change
  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorMsg('');
      try {
        const [analyticsRes, pyrRes] = await Promise.all([
          fetchAnalytics(selectedProvince || undefined, selectedTerritory || undefined, yearFrom, yearTo),
          fetchPyramid(selectedProvince || undefined, selectedTerritory || undefined),
        ]);
        if (!active) return;
        setAnalytics(analyticsRes);
        setPyramidData(pyrRes);
      } catch (err: any) {
        if (!active) return;
        console.error('Failed to load dashboard data', err);
        setErrorMsg(err?.response?.data?.error?.message || 'Impossible de charger les statistiques.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [selectedProvince, selectedTerritory, yearFrom, yearTo]);

  const handleChangeProvince = (provId: string) => {
    setSelectedProvince(provId);
    setSelectedTerritory('');
  };

  const handleSelectAreaFromVisual = (provinceId: string, areaId: string) => {
    if (isAreaLocked) return;
    if (selectedTerritory === areaId) {
      // Toggle off territory selection back to province/national
      setSelectedTerritory('');
    } else {
      if (!isProvinceLocked) {
        setSelectedProvince(provinceId);
      }
      setSelectedTerritory(areaId);
    }
  };

  const handleResetFilters = () => {
    if (!isProvinceLocked) setSelectedProvince('');
    if (!isAreaLocked) setSelectedTerritory('');
    setYearFrom(null);
    setYearTo(null);
  };

  const hasActiveFilters = Boolean(
    (!isProvinceLocked && selectedProvince) ||
      (!isAreaLocked && selectedTerritory) ||
      yearFrom !== null ||
      yearTo !== null
  );

  // CSV Export (preserved existing audited endpoint)
  const handleExportCSV = async () => {
    setExportingCsv(true);
    try {
      await downloadCSV(selectedProvince || undefined, selectedTerritory || undefined);
    } catch (err) {
      console.error('CSV export failed', err);
    } finally {
      setExportingCsv(false);
    }
  };

  // PDF Export (visual capture with clean structured jsPDF fallback)
  const handleExportPDF = async () => {
    setExportingPdf(true);
    const today = new Date().toISOString().slice(0, 10);
    const fileName = `rapport_demographique_${today}.pdf`;

    try {
      let captured = false;
      if (dashboardRef.current) {
        try {
          const canvas = await html2canvas(dashboardRef.current, {
            scale: 1.5,
            useCORS: true,
            backgroundColor: '#E9EAF7',
            logging: false,
            ignoreElements: (el) => el.classList?.contains('leaflet-tile-pane'),
          });
          const imgData = canvas.toDataURL('image/png');
          const orientation = canvas.width >= canvas.height ? 'l' : 'p';
          const pdf = new jsPDF(orientation, 'mm', 'a4');
          const pageW = pdf.internal.pageSize.getWidth();
          const pageH = pdf.internal.pageSize.getHeight();
          const margin = 8;

          // Executive header strip
          pdf.setFillColor(6, 72, 90);
          pdf.rect(0, 0, pageW, 14, 'F');
          pdf.setTextColor(255, 255, 255);
          pdf.setFontSize(11);
          pdf.text(`PDL-145T RDC — Rapport Statistique Démographique (${activeScopeLabel})`, margin, 9);
          pdf.setFontSize(8.5);
          pdf.text(`Généré le ${today}`, pageW - margin, 9, { align: 'right' });

          const usableW = pageW - margin * 2;
          const usableH = pageH - 22;
          const imgH = (canvas.height * usableW) / canvas.width;

          if (imgH <= usableH) {
            pdf.addImage(imgData, 'PNG', margin, 17, usableW, imgH);
          } else {
            const scaledW = (canvas.width * usableH) / canvas.height;
            const xOffset = (pageW - scaledW) / 2;
            pdf.addImage(imgData, 'PNG', Math.max(margin, xOffset), 17, Math.min(usableW, scaledW), usableH);
          }

          pdf.save(fileName);
          captured = true;
        } catch (err) {
          console.warn('html2canvas fallback to structured PDF:', err);
        }
      }

      if (!captured) {
        // Fallback structured PDF report using real analytics numbers
        const pdf = new jsPDF('p', 'mm', 'a4');
        pdf.setFillColor(6, 72, 90);
        pdf.rect(0, 0, 210, 20, 'F');
        pdf.setTextColor(255, 255, 255);
        pdf.setFontSize(14);
        pdf.text('Rapport Statistique Démographique — PDL-145T RDC', 14, 12);
        pdf.setFontSize(9);
        pdf.text(`Zone : ${activeScopeLabel}  |  Date : ${today}`, 14, 17);

        pdf.setTextColor(27, 36, 50);
        let y = 30;
        if (analytics) {
          pdf.setFontSize(12);
          pdf.text('Indicateurs clés', 14, y);
          y += 8;
          pdf.setFontSize(10);
          const lines = [
            `Population totale enregistrée : ${fmt.format(analytics.kpi.population_totale)}`,
            `Parents enregistrés : ${fmt.format(analytics.kpi.hommes + analytics.kpi.femmes)} (Hommes : ${fmt.format(analytics.kpi.hommes)}, Femmes : ${fmt.format(analytics.kpi.femmes)})`,
            `Enfants validés (total) : ${fmt.format(analytics.kpi.enfants)} | Naissances période : ${fmt.format(analytics.kpi.naissances_periode)}`,
            `Garçons : ${fmt.format(analytics.kpi.garcons)} | Filles : ${fmt.format(analytics.kpi.filles)}`,
            `Zones actives : ${analytics.summary.active_areas} / ${analytics.summary.total_areas} | Centres actifs : ${analytics.summary.active_clinics} / ${analytics.summary.total_clinics}`,
          ];
          lines.forEach((line) => {
            pdf.text(line, 14, y);
            y += 6.5;
          });

          y += 6;
          pdf.setFontSize(12);
          pdf.text('Classement des Territoires / Villes actifs', 14, y);
          y += 7;
          pdf.setFontSize(9.5);
          analytics.area_table
            .filter((a) => a.population > 0)
            .slice(0, 15)
            .forEach((a) => {
              pdf.text(
                `${a.area_name} (${a.province_name}) — Pop: ${fmt.format(a.population)} | Parents: ${fmt.format(a.parents)} | Enfants: ${fmt.format(a.enfants)}`,
                14,
                y
              );
              y += 6;
            });
        }
        pdf.save(fileName);
      }
    } finally {
      setExportingPdf(false);
    }
  };

  // Derived data for Donut 2
  const donut2Data = useMemo(() => {
    if (!analytics) return [];
    const activeAreas = analytics.area_table.filter((a) => a.population > 0);
    const effectiveMode = donut2Mode === 'zones' && activeAreas.length <= 1 ? 'types' : donut2Mode;

    if (effectiveMode === 'milieu') {
      return analytics.area_kind_donut.map((d) => ({ name: d.name, value: d.value }));
    }
    if (effectiveMode === 'types') {
      return analytics.birth_types.map((t) => ({ name: t.name, value: t.count }));
    }
    // Top 5 zones + Autres
    const top = activeAreas.slice(0, 5).map((a) => ({ name: a.area_name, value: a.population }));
    const rest = activeAreas.slice(5).reduce((sum, a) => sum + a.population, 0);
    if (rest > 0) top.push({ name: 'Autres zones', value: rest });
    return top;
  }, [analytics, donut2Mode]);

  const donut2Title = useMemo(() => {
    const activeCount = analytics?.area_table.filter((a) => a.population > 0).length ?? 0;
    const effectiveMode = donut2Mode === 'zones' && activeCount <= 1 ? 'types' : donut2Mode;
    if (effectiveMode === 'milieu') return 'Population Urbaine vs Rurale';
    if (effectiveMode === 'types') return 'Répartition par Type de Naissance';
    return 'Population par Territoire / Ville';
  }, [analytics, donut2Mode]);

  // Quick territory options for the Image 1 "At a glance" inline selector
  const quickAreaOptions = useMemo(() => {
    const active = (analytics?.area_table ?? []).filter((a) => a.population > 0);
    if (active.length > 0) return active;
    return (analytics?.area_table ?? []).slice(0, 30);
  }, [analytics]);

  // Filtered table for Geography deep-dive tab
  const filteredFullAreas = useMemo(() => {
    const list = analytics?.area_table ?? [];
    if (!tableSearch.trim()) return list;
    const q = tableSearch.toLowerCase();
    return list.filter(
      (a) =>
        a.area_name.toLowerCase().includes(q) ||
        a.province_name.toLowerCase().includes(q) ||
        (a.area_kind === 'CITY' ? 'ville' : 'territoire').includes(q)
    );
  }, [analytics, tableSearch]);

  const kpi = analytics?.kpi ?? {
    population_totale: 0,
    hommes: 0,
    femmes: 0,
    enfants: 0,
    naissances_periode: 0,
    garcons: 0,
    filles: 0,
    naissances_simples: 0,
    naissances_multiples: 0,
  };
  const summary = analytics?.summary;
  const parentsTotal = kpi.hommes + kpi.femmes;
  const childrenSharePct = kpi.population_totale > 0 ? (kpi.enfants / kpi.population_totale) * 100 : 0;
  const activePeriodLabel =
    yearFrom != null || yearTo != null
      ? `${yearFrom ?? analytics?.year_bounds.min_year ?? '…'} – ${yearTo ?? analytics?.year_bounds.max_year ?? '…'}`
      : analytics?.year_bounds.min_year && analytics?.year_bounds.max_year
        ? `${analytics.year_bounds.min_year} – ${analytics.year_bounds.max_year}`
        : 'Toutes années';

  const topTabs: { id: DashboardTab; label: string }[] = [
    { id: 'overview', label: "Vue d'ensemble" },
    { id: 'trends', label: 'Tendances & Pyramide' },
    { id: 'geography', label: 'Territoires & Centres de Santé' },
  ];

  return (
    <div className="h-screen w-full flex overflow-hidden bg-[#E9EAF7]">
      {/* Reference Image 2 Deep Teal Left Sidebar */}
      <Sidebar
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        provinces={geo.provinces}
        availableTerritories={availableTerritories}
        selectedProvince={selectedProvince}
        selectedTerritory={selectedTerritory}
        onChangeProvince={handleChangeProvince}
        onChangeTerritory={setSelectedTerritory}
        minYearBound={analytics?.year_bounds.min_year ?? null}
        maxYearBound={analytics?.year_bounds.max_year ?? null}
        yearFrom={yearFrom}
        yearTo={yearTo}
        onChangeYearFrom={setYearFrom}
        onChangeYearTo={setYearTo}
        onResetFilters={handleResetFilters}
        hasActiveFilters={hasActiveFilters}
        isProvinceLocked={isProvinceLocked}
        isAreaLocked={isAreaLocked}
        totalPopulation={kpi.population_totale}
        periodBirths={kpi.naissances_periode}
        childrenSharePct={childrenSharePct}
        latestYoyPct={summary?.latest_yoy_pct ?? null}
        scopeLabel={activeScopeLabel}
        user={user}
        onLogout={onLogout}
        onExportPDF={handleExportPDF}
        onExportCSV={handleExportCSV}
        exportingPdf={exportingPdf}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Right Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Bar — Reference Image 2 Navigation Buttons + Branding + Actions */}
        <header className="bg-white border-b border-[#D5D8EC] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg bg-[#06485A] hover:bg-[#0B647A] text-white cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu size={18} />
            </button>

            <img
              src="/pdl145t-logo.jpg"
              alt="PDL-145T"
              className="h-8 object-contain rounded hidden sm:block"
            />

            {/* Reference Image 2 style horizontal tab buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {topTabs.map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3.5 py-2 rounded-md text-[12.5px] font-semibold text-white transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0879B9] shadow-xs'
                        : 'bg-[#06485A] hover:bg-[#0B647A]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right status & primary export buttons */}
          <div className="flex items-center gap-2.5">
            <span className="hidden xl:inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#06485A] bg-[#E9EAF7] px-2.5 py-1.5 rounded-md border border-[#D5D8EC]">
              <span className="w-2 h-2 rounded-full bg-[#0F766E]" />
              Registre synchronisé • {activePeriodLabel}
            </span>

            <button
              type="button"
              onClick={handleExportPDF}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 bg-[#06485A] hover:bg-[#0B647A] active:bg-[#0879B9] text-white px-3.5 py-2 rounded-md text-[12.5px] font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              <FileText size={15} />
              <span>{exportingPdf ? 'Génération…' : 'Rapport PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              disabled={exportingCsv}
              className="inline-flex items-center gap-1.5 bg-[#0879B9] hover:bg-[#0B647A] text-white px-3.5 py-2 rounded-md text-[12.5px] font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              <Download size={15} />
              <span>{exportingCsv ? 'Export…' : 'Export CSV'}</span>
            </button>
          </div>
        </header>

        {/* Scrollable Pale Lavender (#E9EAF7) Dashboard Canvas */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-5 bg-[#E9EAF7]">
          <div ref={dashboardRef} className="max-w-[1600px] mx-auto space-y-4">
            {errorMsg && (
              <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] rounded-xl px-4 py-3 text-sm font-medium">
                {errorMsg}
              </div>
            )}

            {/* =================================================================
                ROW 1 — REFERENCE IMAGE 1 TOP KPI & SUMMARY RIBBON (5-CARD STRIP)
                ================================================================= */}
            <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3.5 items-stretch">
              {/* Card 1: Dashboard Identity Card (like Image 1 "Global Population Dashboard") */}
              <div className="xl:col-span-2 bg-white rounded-xl border border-[#D5D8EC] shadow-xs px-4 py-3.5 flex flex-col justify-center">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0879B9]">
                  Surveillance RDC
                </span>
                <h1 className="text-[19px] font-extrabold text-[#1B2432] leading-tight mt-0.5">
                  Tableau de bord
                </h1>
                <p className="text-[11.5px] text-[#5A647A] mt-1 truncate" title={activeScopeLabel}>
                  Zone : <strong className="text-[#06485A]">{activeScopeLabel}</strong>
                </p>
              </div>

              {/* Card 2: Split Total Population Card (like Image 1 "TOTAL POPULATION: 1970 | 2020") */}
              <div className="xl:col-span-2 bg-[#F5F6FC] rounded-xl border border-[#D5D8EC] shadow-xs p-1.5 flex flex-col gap-1.5">
                <div className="bg-white rounded-lg py-1 px-2 text-center border border-[#E4E7F4]">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#06485A]">
                    Population Totale
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 flex-1">
                  <div className="bg-white rounded-lg p-2 text-center border border-[#E4E7F4] flex flex-col justify-center">
                    <span className="text-[10px] font-medium text-[#5A647A]">Enregistrée</span>
                    <span className="text-[20px] font-extrabold text-[#1B2432] tabular-nums leading-tight mt-0.5">
                      {loading && !analytics ? '—' : fmt.format(kpi.population_totale)}
                    </span>
                  </div>
                  <div className="bg-white rounded-lg p-2 text-center border border-[#E4E7F4] flex flex-col justify-center">
                    <span className="text-[10px] font-medium text-[#5A647A]">Enfants</span>
                    <span className="text-[20px] font-extrabold text-[#9566A8] tabular-nums leading-tight mt-0.5">
                      {loading && !analytics ? '—' : fmt.format(kpi.enfants)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 3: Split Extremes Card (like Image 1 "2020 POPULATION: Smallest | Largest") */}
              <div className="xl:col-span-3 bg-[#F5F6FC] rounded-xl border border-[#D5D8EC] shadow-xs p-1.5 flex flex-col gap-1.5">
                <div className="bg-white rounded-lg py-1 px-2 text-center border border-[#E4E7F4]">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#06485A]">
                    {selectedTerritory ? 'Naissances sur la période' : 'Extrêmes des Zones Actives'}
                  </span>
                </div>
                {selectedTerritory ? (
                  <div className="grid grid-cols-2 gap-1.5 flex-1">
                    <div className="bg-white rounded-lg p-2 text-center border border-[#E4E7F4] flex flex-col justify-center">
                      <span className="text-[10px] font-medium text-[#5A647A]">Simples</span>
                      <span className="text-[19px] font-extrabold text-[#06485A] tabular-nums leading-tight mt-0.5">
                        {fmt.format(kpi.naissances_simples)}
                      </span>
                    </div>
                    <div className="bg-white rounded-lg p-2 text-center border border-[#E4E7F4] flex flex-col justify-center">
                      <span className="text-[10px] font-medium text-[#5A647A]">Jumeaux / Mult.</span>
                      <span className="text-[19px] font-extrabold text-[#9566A8] tabular-nums leading-tight mt-0.5">
                        {fmt.format(kpi.naissances_multiples)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 flex-1">
                    <div className="bg-white rounded-lg p-2 text-center border border-[#E4E7F4] flex flex-col justify-center min-w-0">
                      <span
                        className="text-[10px] font-medium text-[#5A647A] truncate"
                        title={summary?.smallest_area?.area_name}
                      >
                        Min : {summary?.smallest_area?.area_name ?? '—'}
                      </span>
                      <span className="text-[19px] font-extrabold text-[#1B2432] tabular-nums leading-tight mt-0.5">
                        {summary?.smallest_area ? fmt.format(summary.smallest_area.population) : '0'}
                      </span>
                    </div>
                    <div className="bg-white rounded-lg p-2 text-center border border-[#E4E7F4] flex flex-col justify-center min-w-0">
                      <span
                        className="text-[10px] font-medium text-[#5A647A] truncate"
                        title={summary?.largest_area?.area_name}
                      >
                        Max : {summary?.largest_area?.area_name ?? '—'}
                      </span>
                      <span className="text-[19px] font-extrabold text-[#0879B9] tabular-nums leading-tight mt-0.5">
                        {summary?.largest_area ? fmt.format(summary.largest_area.population) : '0'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Card 4: Zone Figures at a Glance + Quick Selector (Image 1 signature wide card) */}
              <div className="md:col-span-2 xl:col-span-4 bg-white rounded-xl border border-[#D5D8EC] shadow-xs px-4 py-2.5 flex flex-col justify-between">
                <p className="text-[11px] font-semibold text-[#5A647A] text-center mb-1.5">
                  Indicateurs démographiques clés — filtrez rapidement par territoire / ville
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center">
                  <div className="text-center">
                    <p className="text-[10px] text-[#5A647A]">Hommes</p>
                    <p className="text-[17px] font-extrabold text-[#06485A] tabular-nums">
                      {fmt.format(kpi.hommes)}
                    </p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] text-[#5A647A]">Femmes</p>
                    <p className="text-[17px] font-extrabold text-[#9566A8] tabular-nums">
                      {fmt.format(kpi.femmes)}
                    </p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] text-[#5A647A]">Naissances</p>
                    <p className="text-[17px] font-extrabold text-[#1B2432] tabular-nums">
                      {fmt.format(kpi.naissances_periode)}
                    </p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] text-[#5A647A]">Centres actifs</p>
                    <p className="text-[17px] font-extrabold text-[#0879B9] tabular-nums">
                      {fmt.format(summary?.active_clinics ?? 0)}
                    </p>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <select
                      aria-label="Sélection rapide d'un territoire"
                      disabled={isAreaLocked}
                      value={selectedTerritory}
                      onChange={(e) => {
                        const areaId = e.target.value;
                        if (!areaId) {
                          setSelectedTerritory('');
                        } else {
                          const found =
                            quickAreaOptions.find((a) => a.area_id === areaId) ??
                            geo.territoires.find((t) => t.id === areaId);
                          if (found) {
                            const provId = 'province_id' in found ? found.province_id : '';
                            if (!isProvinceLocked && provId) setSelectedProvince(provId);
                            setSelectedTerritory(areaId);
                          }
                        }
                      }}
                      className="w-full bg-[#E9EAF7] hover:bg-[#DFE1F4] text-[#06485A] font-semibold text-[11.5px] rounded-md px-2 py-2 border border-[#C6CAE6] focus:outline-none focus:border-[#0879B9] cursor-pointer disabled:opacity-60"
                    >
                      <option value="">Toutes ({summary?.active_areas ?? 0})</option>
                      {quickAreaOptions.map((a) => (
                        <option key={a.area_id} value={a.area_id}>
                          {a.area_name} ({fmt.format(a.population)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Card 5: Compact Actions / Source Card (Image 1 top-right card) */}
              <div className="xl:col-span-1 bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-2.5 flex flex-row xl:flex-col items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportPDF}
                  disabled={exportingPdf}
                  className="w-full flex items-center justify-center gap-1 bg-[#06485A] hover:bg-[#0B647A] text-white text-[11px] font-semibold py-1.5 px-2 rounded-md transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <FileText size={13} />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  disabled={exportingCsv}
                  className="w-full flex items-center justify-center gap-1 bg-[#0879B9] hover:bg-[#0B647A] text-white text-[11px] font-semibold py-1.5 px-2 rounded-md transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <Download size={13} />
                  <span>CSV</span>
                </button>
              </div>
            </section>

            {/* Loading shimmer only on initial load */}
            {loading && !analytics ? (
              <div className="bg-white rounded-xl border border-[#D5D8EC] py-20 text-center text-[#5A647A] animate-pulse">
                Synchronisation des statistiques en cours…
              </div>
            ) : (
              <>
                {/* =============================================================
                    TAB 1: VUE D'ENSEMBLE (FULL REFERENCE IMAGE 1 LAYOUT)
                    ============================================================= */}
                {activeTab === 'overview' && analytics && (
                  <>
                    {/* ROW 2: Donut 1 (3 cols) | Donut 2 (3 cols) | Comparative Multi-Line Chart (6 cols) */}
                    <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4">
                      <div className="xl:col-span-3">
                        <DonutCard
                          title="Structure de la Population"
                          subtitle="Parents & Enfants par sexe"
                          data={analytics.composition_donut.map((d) => ({
                            name: d.name,
                            value: d.value,
                          }))}
                          colors={['#9566A8', '#4A1D6B', '#C8A895', '#06485A']}
                        />
                      </div>

                      <div className="xl:col-span-3">
                        <DonutCard
                          title={donut2Title}
                          subtitle={`Période : ${activePeriodLabel}`}
                          data={donut2Data}
                          headerRight={
                            <div className="inline-flex rounded-md border border-[#D5D8EC] bg-[#F5F6FC] p-0.5 text-[10px] font-semibold">
                              <button
                                type="button"
                                onClick={() => setDonut2Mode('zones')}
                                className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                                  donut2Mode === 'zones'
                                    ? 'bg-[#0879B9] text-white'
                                    : 'text-[#06485A] hover:bg-[#E9EAF7]'
                                }`}
                              >
                                Zones
                              </button>
                              <button
                                type="button"
                                onClick={() => setDonut2Mode('milieu')}
                                className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                                  donut2Mode === 'milieu'
                                    ? 'bg-[#0879B9] text-white'
                                    : 'text-[#06485A] hover:bg-[#E9EAF7]'
                                }`}
                              >
                                Milieu
                              </button>
                              <button
                                type="button"
                                onClick={() => setDonut2Mode('types')}
                                className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                                  donut2Mode === 'types'
                                    ? 'bg-[#0879B9] text-white'
                                    : 'text-[#06485A] hover:bg-[#E9EAF7]'
                                }`}
                              >
                                Types
                              </button>
                            </div>
                          }
                        />
                      </div>

                      <div className="md:col-span-2 xl:col-span-6">
                        <ComparativeLineChart
                          comparative={analytics.comparative}
                          birthsByYear={analytics.births_by_year}
                        />
                      </div>
                    </section>

                    {/* ROW 3: Choropleth Map (5 cols) | Ranked Table w/ Data Bars (4 cols) | Growth / Annual Bar Chart (3 cols) */}
                    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-5 bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex flex-col">
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <div>
                            <h3 className="text-[14px] font-bold text-[#1B2432] flex items-center gap-1.5">
                              <MapPin size={16} className="text-[#06485A]" />
                              Cartographie Démographique RDC
                            </h3>
                            <p className="text-[11px] text-[#5A647A] mt-0.5">
                              Cliquez sur un territoire pour filtrer les graphiques
                            </p>
                          </div>
                          {selectedTerritory && !isAreaLocked && (
                            <button
                              type="button"
                              onClick={() => setSelectedTerritory('')}
                              className="text-[11px] font-semibold bg-[#06485A] hover:bg-[#0B647A] text-white px-2.5 py-1 rounded-md cursor-pointer"
                            >
                              Vue élargie
                            </button>
                          )}
                        </div>
                        <div className="flex-1 min-h-[300px]">
                          <MapRDC
                            data={mapData}
                            selectedProvince={selectedProvince}
                            selectedTerritory={selectedTerritory}
                            onSelectTerritory={handleSelectAreaFromVisual}
                          />
                        </div>
                      </div>

                      <div className="lg:col-span-4">
                        <RankedBarTable
                          areas={analytics.area_table}
                          clinics={analytics.clinic_table}
                          selectedTerritory={selectedTerritory}
                          onSelectArea={handleSelectAreaFromVisual}
                          maxRows={9}
                        />
                      </div>

                      <div className="lg:col-span-3">
                        <GrowthBarChart birthsByYear={analytics.births_by_year} />
                      </div>
                    </section>

                    {/* ROW 4: Age Pyramid (preserved core chart) & Monthly Combo Chart (Reference Image 2 style) */}
                    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-5 bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex flex-col">
                        <div className="flex items-center justify-between mb-2">
                          <div>
                            <h3 className="text-[14px] font-bold text-[#1B2432]">
                              Pyramide des Âges (Hommes vs Femmes)
                            </h3>
                            <p className="text-[11px] text-[#5A647A] mt-0.5">
                              Parents et enfants validés avec date/année de naissance connue
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-[#06485A] bg-[#E9EAF7] px-2 py-0.5 rounded">
                            {fmt.format(parentsTotal)} parents
                          </span>
                        </div>
                        <AgePyramid data={pyramidData} />
                      </div>

                      <div className="lg:col-span-7 bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex flex-col">
                        <div className="flex items-center justify-between mb-2">
                          <div>
                            <h3 className="text-[14px] font-bold text-[#1B2432]">
                              Dynamique Mensuelle des Naissances Validées
                            </h3>
                            <p className="text-[11px] text-[#5A647A] mt-0.5">
                              Volume mensuel (barres) et répartition Garçons / Filles (courbes) — 24 derniers mois de la période
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-[#0879B9] bg-[#E9EAF7] px-2 py-0.5 rounded">
                            {analytics.monthly_trend.length} mois
                          </span>
                        </div>
                        <MonthlyComboChart data={analytics.monthly_trend} />
                      </div>
                    </section>
                  </>
                )}

                {/* =============================================================
                    TAB 2: TENDANCES & PYRAMIDE (FOCUSED TEMPORAL ANALYSIS)
                    ============================================================= */}
                {activeTab === 'trends' && analytics && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <MetricTile
                        icon={<Calendar size={18} />}
                        label="Naissances sur la période"
                        value={fmt.format(kpi.naissances_periode)}
                        hint={`Période : ${activePeriodLabel}`}
                        accent="#06485A"
                      />
                      <MetricTile
                        icon={<Users size={18} />}
                        label="Ratio Garçons / Filles"
                        value={
                          kpi.filles > 0
                            ? `${((kpi.garcons / kpi.filles) * 100).toFixed(1)} H / 100 F`
                            : '—'
                        }
                        hint={`${fmt.format(kpi.garcons)} garçons • ${fmt.format(kpi.filles)} filles`}
                        accent="#0879B9"
                      />
                      <MetricTile
                        icon={<Activity size={18} />}
                        label={`Dernière année (${summary?.latest_year ?? '—'})`}
                        value={fmt.format(summary?.latest_year_births ?? 0)}
                        hint={
                          summary?.latest_yoy_pct != null
                            ? `${summary.latest_yoy_pct > 0 ? '+' : ''}${summary.latest_yoy_pct.toFixed(1)}% vs année précédente`
                            : 'Naissances validées'
                        }
                        accent="#9566A8"
                      />
                      <MetricTile
                        icon={<Building2 size={18} />}
                        label="Taux naissances gémellaires"
                        value={
                          kpi.naissances_periode > 0
                            ? `${((kpi.naissances_multiples / kpi.naissances_periode) * 100).toFixed(1)}%`
                            : '0%'
                        }
                        hint={`${fmt.format(kpi.naissances_multiples)} naissances multiples`}
                        accent="#4A1D6B"
                      />
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-7">
                        <ComparativeLineChart
                          comparative={analytics.comparative}
                          birthsByYear={analytics.births_by_year}
                        />
                      </div>
                      <div className="lg:col-span-5">
                        <GrowthBarChart birthsByYear={analytics.births_by_year} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-7 bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4">
                        <h3 className="text-[14px] font-bold text-[#1B2432] mb-1">
                          Évolution Mensuelle des Naissances Validées
                        </h3>
                        <p className="text-[11px] text-[#5A647A] mb-3">
                          Saisonnalité et suivi mensuel par sexe
                        </p>
                        <MonthlyComboChart data={analytics.monthly_trend} />
                      </div>

                      <div className="lg:col-span-5 bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4">
                        <h3 className="text-[14px] font-bold text-[#1B2432] mb-1">
                          Pyramide des Âges
                        </h3>
                        <p className="text-[11px] text-[#5A647A] mb-3">
                          Distribution démographique complète par tranche de 10 ans
                        </p>
                        <AgePyramid data={pyramidData} />
                      </div>
                    </div>
                  </div>
                )}

                {/* =============================================================
                    TAB 3: TERRITOIRES & CENTRES DE SANTÉ (GEOGRAPHIC DEEP-DIVE)
                    ============================================================= */}
                {activeTab === 'geography' && analytics && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      <div className="lg:col-span-7 bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex flex-col">
                        <div className="flex items-center justify-between mb-2">
                          <div>
                            <h3 className="text-[14px] font-bold text-[#1B2432] flex items-center gap-1.5">
                              <MapPin size={16} className="text-[#06485A]" />
                              Carte Interactive des Territoires & Villes (PDL-145T)
                            </h3>
                            <p className="text-[11px] text-[#5A647A]">
                              {summary?.active_areas ?? 0} zones actives sur {summary?.total_areas ?? 0} •{' '}
                              {summary?.active_clinics ?? 0} centres actifs sur {summary?.total_clinics ?? 0}
                            </p>
                          </div>
                          {selectedTerritory && !isAreaLocked && (
                            <button
                              type="button"
                              onClick={() => setSelectedTerritory('')}
                              className="text-xs font-semibold bg-[#06485A] hover:bg-[#0B647A] text-white px-3 py-1.5 rounded-md cursor-pointer"
                            >
                              Réinitialiser territoire
                            </button>
                          )}
                        </div>
                        <div className="flex-1 min-h-[380px]">
                          <MapRDC
                            data={mapData}
                            selectedProvince={selectedProvince}
                            selectedTerritory={selectedTerritory}
                            onSelectTerritory={handleSelectAreaFromVisual}
                          />
                        </div>
                      </div>

                      <div className="lg:col-span-5">
                        <RankedBarTable
                          areas={analytics.area_table}
                          clinics={analytics.clinic_table}
                          selectedTerritory={selectedTerritory}
                          onSelectArea={handleSelectAreaFromVisual}
                          maxRows={14}
                        />
                      </div>
                    </div>

                    {/* Full Searchable Statistical Table */}
                    <div className="bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                        <div>
                          <h3 className="text-[14px] font-bold text-[#1B2432]">
                            Tableau Statistique Détaillé par Territoire / Ville
                          </h3>
                          <p className="text-[11px] text-[#5A647A]">
                            {filteredFullAreas.length} entités affichées dans le périmètre courant
                          </p>
                        </div>
                        <div className="relative w-full sm:w-64">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5A647A]" />
                          <input
                            type="text"
                            value={tableSearch}
                            onChange={(e) => setTableSearch(e.target.value)}
                            placeholder="Rechercher province ou territoire…"
                            className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#D5D8EC] rounded-lg focus:outline-none focus:border-[#0879B9]"
                          />
                        </div>
                      </div>

                      <div className="overflow-x-auto max-h-[360px]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 bg-[#EEF0FA] text-[#1B2432] font-bold">
                            <tr>
                              <th className="py-2.5 px-3">Province</th>
                              <th className="py-2.5 px-3">Territoire / Ville</th>
                              <th className="py-2.5 px-3">Type</th>
                              <th className="py-2.5 px-3 text-right">Hommes</th>
                              <th className="py-2.5 px-3 text-right">Femmes</th>
                              <th className="py-2.5 px-3 text-right">Enfants</th>
                              <th className="py-2.5 px-3 text-right">Centres</th>
                              <th className="py-2.5 px-3 text-right">Population</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#ECEEF8]">
                            {filteredFullAreas.slice(0, 60).map((row) => {
                              const maxPop = Math.max(1, analytics.area_table[0]?.population ?? 1);
                              const barPct = Math.round((row.population / maxPop) * 100);
                              return (
                                <tr
                                  key={row.area_id}
                                  onClick={() => handleSelectAreaFromVisual(row.province_id, row.area_id)}
                                  className={`cursor-pointer transition-colors ${
                                    selectedTerritory === row.area_id
                                      ? 'bg-[#E9EAF7] font-semibold'
                                      : 'hover:bg-[#F5F6FC]'
                                  }`}
                                >
                                  <td className="py-2 px-3 text-[#5A647A]">{row.province_name}</td>
                                  <td className="py-2 px-3 font-medium text-[#1B2432]">{row.area_name}</td>
                                  <td className="py-2 px-3">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                                        row.area_kind === 'CITY'
                                          ? 'bg-[#E9EAF7] text-[#4A1D6B]'
                                          : 'bg-[#E6F4F8] text-[#06485A]'
                                      }`}
                                    >
                                      {row.area_kind === 'CITY' ? 'Ville' : 'Territoire'}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums">{fmt.format(row.hommes)}</td>
                                  <td className="py-2 px-3 text-right tabular-nums">{fmt.format(row.femmes)}</td>
                                  <td className="py-2 px-3 text-right tabular-nums font-medium text-[#9566A8]">
                                    {fmt.format(row.enfants)}
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums text-[#5A647A]">
                                    {row.active_clinics}/{row.clinics_count}
                                  </td>
                                  <td className="py-2 px-3">
                                    <div className="flex items-center justify-end gap-2">
                                      <span className="font-bold text-[#1B2432] tabular-nums">
                                        {fmt.format(row.population)}
                                      </span>
                                      <div className="w-20 h-2 bg-[#F1F2FA] rounded-xs overflow-hidden">
                                        <div
                                          className="h-full bg-[#939ED8]"
                                          style={{ width: `${barPct}%` }}
                                        />
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

function MetricTile({
  icon,
  label,
  value,
  hint,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint: string;
  accent: string;
}) {
  return (
    <div className="bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex items-start justify-between gap-3">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5A647A]">{label}</p>
        <p className="text-[24px] font-extrabold text-[#1B2432] tabular-nums mt-1 leading-tight">{value}</p>
        <p className="text-[11.5px] text-[#5A647A] mt-1">{hint}</p>
      </div>
      <div
        className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
        style={{ backgroundColor: accent }}
      >
        {icon}
      </div>
    </div>
  );
}
