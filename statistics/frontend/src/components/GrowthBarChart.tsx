import { useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  LabelList,
  ReferenceLine,
} from 'recharts';
import type { YearlyBirthRow } from '../services/api';

const fmt = new Intl.NumberFormat('fr-FR');

interface GrowthBarChartProps {
  birthsByYear: YearlyBirthRow[];
}

export default function GrowthBarChart({ birthsByYear }: GrowthBarChartProps) {
  const [mode, setMode] = useState<'volume' | 'growth'>('volume');

  // Show the 6 most recent years in the selected range for clear vertical bar labels (like Image 1 bottom-right)
  const slice = birthsByYear.slice(-6);
  const growthSlice = slice.filter((r) => r.yoy_growth_pct !== null);

  return (
    <div className="bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-[#1B2432] leading-snug truncate">
            {mode === 'volume' ? 'Naissances par Année' : 'Variation Annuelle (%)'}
          </h3>
          <p className="text-[11px] text-[#5A647A] mt-0.5">
            {mode === 'volume' ? 'Dernières années de la période' : 'Croissance vs année précédente'}
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[#D5D8EC] bg-[#F5F6FC] p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setMode('volume')}
            className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
              mode === 'volume'
                ? 'bg-[#0879B9] text-white'
                : 'text-[#06485A] hover:bg-[#E9EAF7]'
            }`}
          >
            Volume
          </button>
          <button
            type="button"
            onClick={() => setMode('growth')}
            className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
              mode === 'growth'
                ? 'bg-[#0879B9] text-white'
                : 'text-[#06485A] hover:bg-[#E9EAF7]'
            }`}
          >
            Taux %
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-[240px]">
        {mode === 'volume' ? (
          slice.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-xs text-[#5A647A]">
              Aucune donnée disponible
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={slice} margin={{ top: 22, right: 8, left: -18, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E4E7F4" />
                <XAxis
                  dataKey="year"
                  tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#5A647A' }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  formatter={(value: any) => [fmt.format(Number(value) || 0), 'Naissances validées']}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#D5D8EC',
                    borderRadius: 8,
                    fontSize: 12,
                    boxShadow: '0 6px 18px rgba(6, 72, 90, 0.12)',
                  }}
                />
                <Bar dataKey="total" radius={[4, 4, 0, 0]} maxBarSize={36}>
                  {slice.map((entry, idx) => (
                    <Cell
                      key={entry.year}
                      fill={idx === slice.length - 1 ? '#0879B9' : '#939ED8'}
                    />
                  ))}
                  <LabelList
                    dataKey="total"
                    position="top"
                    formatter={(v: any) => fmt.format(Number(v) || 0)}
                    style={{ fontSize: 11, fontWeight: 700, fill: '#1B2432' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )
        ) : growthSlice.length === 0 ? (
          <div className="h-[240px] flex items-center justify-center text-xs text-[#5A647A] text-center px-4">
            Sélectionnez au moins 2 années pour afficher le taux de variation annuelle
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={growthSlice} margin={{ top: 22, right: 8, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E4E7F4" />
              <XAxis
                dataKey="year"
                tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#5A647A' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${v}%`}
              />
              <ReferenceLine y={0} stroke="#64748B" />
              <Tooltip
                formatter={(value: any) => {
                  const n = Number(value);
                  return [`${n > 0 ? '+' : ''}${n.toFixed(1)}%`, 'Variation annuelle'];
                }}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#D5D8EC',
                  borderRadius: 8,
                  fontSize: 12,
                  boxShadow: '0 6px 18px rgba(6, 72, 90, 0.12)',
                }}
              />
              <Bar dataKey="yoy_growth_pct" radius={[4, 4, 0, 0]} maxBarSize={36}>
                {growthSlice.map((entry) => (
                  <Cell
                    key={entry.year}
                    fill={(entry.yoy_growth_pct ?? 0) >= 0 ? '#06485A' : '#9566A8'}
                  />
                ))}
                <LabelList
                  dataKey="yoy_growth_pct"
                  position="top"
                  formatter={(v: any) => {
                    const n = Number(v);
                    return `${n > 0 ? '+' : ''}${n.toFixed(0)}%`;
                  }}
                  style={{ fontSize: 10.5, fontWeight: 700, fill: '#1B2432' }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
