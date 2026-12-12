import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { AreaStatRow, ClinicStatRow } from '../services/api';

const fmt = new Intl.NumberFormat('fr-FR');

interface RankedBarTableProps {
  areas: AreaStatRow[];
  clinics: ClinicStatRow[];
  selectedTerritory: string;
  onSelectArea: (provinceId: string, areaId: string) => void;
  maxRows?: number;
}

export default function RankedBarTable({
  areas,
  clinics,
  selectedTerritory,
  onSelectArea,
  maxRows = 10,
}: RankedBarTableProps) {
  const defaultTab = selectedTerritory ? 'clinics' : 'areas';
  const [tab, setTab] = useState<'areas' | 'clinics'>(defaultTab);
  const [metric, setMetric] = useState<'population' | 'enfants'>('population');
  const [sortDesc, setSortDesc] = useState(true);

  const activeTab = selectedTerritory && areas.length <= 1 ? 'clinics' : tab;

  const sortedAreas = useMemo(() => {
    const active = areas.filter((a) => a.population > 0);
    const base = active.length > 0 ? active : areas;
    const copy = [...base].sort((a, b) => {
      const diff = a[metric] - b[metric];
      return sortDesc ? -diff : diff;
    });
    return copy.slice(0, maxRows);
  }, [areas, metric, sortDesc, maxRows]);

  const sortedClinics = useMemo(() => {
    const copy = [...clinics].sort((a, b) => (sortDesc ? b.births - a.births : a.births - b.births));
    return copy.slice(0, maxRows);
  }, [clinics, sortDesc, maxRows]);

  const maxAreaVal = useMemo(
    () => Math.max(1, ...sortedAreas.map((a) => a[metric])),
    [sortedAreas, metric]
  );

  const maxClinicVal = useMemo(
    () => Math.max(1, ...sortedClinics.map((c) => c.births)),
    [sortedClinics]
  );

  return (
    <div className="bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-[#1B2432] leading-snug truncate">
            {activeTab === 'areas' ? 'Classement par Territoire / Ville' : 'Top Centres de Santé'}
          </h3>
          <p className="text-[11px] text-[#5A647A] mt-0.5">
            {activeTab === 'areas'
              ? 'Cliquez sur une zone pour filtrer'
              : 'Classés par naissances validées'}
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[#D5D8EC] bg-[#F5F6FC] p-0.5 text-[11px] font-semibold">
          {areas.length > 1 && (
            <button
              type="button"
              onClick={() => setTab('areas')}
              className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                activeTab === 'areas'
                  ? 'bg-[#0879B9] text-white'
                  : 'text-[#06485A] hover:bg-[#E9EAF7]'
              }`}
            >
              Zones
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('clinics')}
            className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
              activeTab === 'clinics'
                ? 'bg-[#0879B9] text-white'
                : 'text-[#06485A] hover:bg-[#E9EAF7]'
            }`}
          >
            Centres
          </button>
        </div>
      </div>

      {/* Statistical Table with Horizontal Data Bars (Reference Image 1 Bottom-Middle) */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#EEF0FA] text-[#1B2432] text-[11px] font-bold">
              <th className="py-2 px-2.5 rounded-l-md">
                {activeTab === 'areas' ? 'Territoire / Ville' : 'Centre de Santé'}
              </th>
              <th className="py-2 px-2.5 rounded-r-md">
                <div className="flex items-center justify-end gap-1.5">
                  {activeTab === 'areas' ? (
                    <button
                      type="button"
                      onClick={() => setMetric(metric === 'population' ? 'enfants' : 'population')}
                      className="text-[#06485A] hover:underline cursor-pointer"
                      title="Basculer entre Population totale et Enfants"
                    >
                      {metric === 'population' ? 'Population' : 'Enfants'}
                    </button>
                  ) : (
                    <span>Naissances</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setSortDesc((s) => !s)}
                    className="text-[#06485A] hover:text-[#0879B9] cursor-pointer"
                    title="Inverser le tri"
                  >
                    {sortDesc ? <ArrowDown size={12} /> : <ArrowUp size={12} />}
                  </button>
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECEEF8] text-[12px]">
            {activeTab === 'areas' ? (
              sortedAreas.length === 0 ? (
                <tr>
                  <td colSpan={2} className="py-8 text-center text-xs text-[#5A647A]">
                    Aucune zone trouvée
                  </td>
                </tr>
              ) : (
                sortedAreas.map((row) => {
                  const val = row[metric];
                  const pct = Math.max(val > 0 ? 4 : 0, Math.round((val / maxAreaVal) * 100));
                  const isSel = selectedTerritory === row.area_id;
                  return (
                    <tr
                      key={row.area_id}
                      onClick={() => onSelectArea(row.province_id, row.area_id)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-[#E9EAF7]/80 font-semibold' : 'hover:bg-[#F5F6FC]'
                      }`}
                    >
                      <td className="py-2 px-2.5 align-middle">
                        <div className="text-[#1B2432] font-medium leading-tight truncate max-w-[130px]" title={`${row.area_name} (${row.province_name})`}>
                          {row.area_name}
                        </div>
                        <div className="text-[10px] text-[#5A647A] leading-tight">
                          {row.area_kind === 'CITY' ? 'Ville' : 'Territoire'} • {row.province_name}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 align-middle">
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-[11.5px] font-semibold text-[#1B2432] tabular-nums w-12 text-right shrink-0">
                            {fmt.format(val)}
                          </span>
                          <div className="w-20 sm:w-24 h-2.5 bg-[#F1F2FA] rounded-xs overflow-hidden shrink-0">
                            <div
                              className="h-full rounded-xs transition-all duration-300"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: isSel ? '#0879B9' : '#939ED8',
                              }}
                            />
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )
            ) : sortedClinics.length === 0 ? (
              <tr>
                <td colSpan={2} className="py-8 text-center text-xs text-[#5A647A]">
                  Aucun centre actif sur cette période
                </td>
              </tr>
            ) : (
              sortedClinics.map((row) => {
                const pct = Math.max(row.births > 0 ? 4 : 0, Math.round((row.births / maxClinicVal) * 100));
                return (
                  <tr key={row.clinic_id} className="hover:bg-[#F5F6FC] transition-colors">
                    <td className="py-2 px-2.5 align-middle">
                      <div
                        className="text-[#1B2432] font-medium leading-tight truncate max-w-[140px]"
                        title={row.clinic_name}
                      >
                        {row.clinic_name}
                      </div>
                      <div className="text-[10px] text-[#5A647A] leading-tight">{row.area_name}</div>
                    </td>
                    <td className="py-2 px-2.5 align-middle">
                      <div className="flex items-center justify-end gap-2">
                        <span className="text-[11.5px] font-semibold text-[#1B2432] tabular-nums w-10 text-right shrink-0">
                          {fmt.format(row.births)}
                        </span>
                        <div className="w-20 sm:w-24 h-2.5 bg-[#F1F2FA] rounded-xs overflow-hidden shrink-0">
                          <div
                            className="h-full rounded-xs transition-all duration-300"
                            style={{ width: `${pct}%`, backgroundColor: '#9566A8' }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
