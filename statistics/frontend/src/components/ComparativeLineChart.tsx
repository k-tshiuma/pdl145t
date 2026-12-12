import { useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import type { YearlyBirthRow } from '../services/api';

// Reference Image 1 comparative line palette (warm sand -> dark charcoal -> mauve -> lilac -> deep plum -> petrol teal)
const YEAR_LINE_COLORS = [
  '#C8A895',
  '#334155',
  '#9566A8',
  '#C0A5D4',
  '#A84A84',
  '#06485A',
];

const fmt = new Intl.NumberFormat('fr-FR');

interface ComparativeLineChartProps {
  comparative: {
    unit: 'area' | 'clinic';
    years: number[];
    rows: Record<string, any>[];
  };
  birthsByYear: YearlyBirthRow[];
}

export default function ComparativeLineChart({ comparative, birthsByYear }: ComparativeLineChartProps) {
  const hasComparative = comparative.rows.length >= 2 && comparative.years.length >= 1;
  const [mode, setMode] = useState<'zone' | 'yearly'>(hasComparative ? 'zone' : 'yearly');

  const activeMode = !hasComparative && mode === 'zone' ? 'yearly' : mode;

  return (
    <div className="bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div>
          <h3 className="text-[14px] font-bold text-[#1B2432] leading-snug">
            {activeMode === 'zone'
              ? comparative.unit === 'clinic'
                ? 'Comparaison des naissances par centre de santé et année'
                : 'Comparaison des naissances par territoire / ville et année'
              : 'Évolution annuelle des naissances (Total, Garçons, Filles)'}
          </h3>
          <p className="text-[11px] text-[#5A647A] mt-0.5">
            {activeMode === 'zone'
              ? `Top ${comparative.rows.length} ${comparative.unit === 'clinic' ? 'centres actifs' : 'zones actives'} sur ${comparative.years.length} années`
              : 'Naissances validées enregistrées dans le registre central'}
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[#D5D8EC] bg-[#F5F6FC] p-0.5 text-[11px] font-semibold">
          {hasComparative && (
            <button
              type="button"
              onClick={() => setMode('zone')}
              className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                activeMode === 'zone'
                  ? 'bg-[#0879B9] text-white'
                  : 'text-[#06485A] hover:bg-[#E9EAF7]'
              }`}
            >
              Par zone
            </button>
          )}
          <button
            type="button"
            onClick={() => setMode('yearly')}
            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
              activeMode === 'yearly'
                ? 'bg-[#0879B9] text-white'
                : 'text-[#06485A] hover:bg-[#E9EAF7]'
            }`}
          >
            Par année
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-[205px]">
        {activeMode === 'zone' && hasComparative ? (
          <ResponsiveContainer width="100%" height={215}>
            <LineChart data={comparative.rows} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E4E7F4" />
              <XAxis
                dataKey="label"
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
                formatter={(value: any, name: any) => [fmt.format(Number(value) || 0), name]}
                labelFormatter={(label, payload) => payload?.[0]?.payload?.fullName ?? label}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#D5D8EC',
                  borderRadius: 8,
                  fontSize: 12,
                  boxShadow: '0 6px 18px rgba(6, 72, 90, 0.12)',
                }}
              />
              <Legend
                verticalAlign="top"
                align="left"
                height={30}
                iconType="circle"
                iconSize={8}
                wrapperStyle={{ fontSize: 11, paddingBottom: 4 }}
              />
              {comparative.years.map((yr, idx) => (
                <Line
                  key={yr}
                  type="monotone"
                  dataKey={`y${yr}`}
                  name={`Naissances ${yr}`}
                  stroke={YEAR_LINE_COLORS[idx % YEAR_LINE_COLORS.length]}
                  strokeWidth={idx === comparative.years.length - 1 ? 2.4 : 1.7}
                  dot={{ r: 3, strokeWidth: 1.5, fill: '#FFFFFF' }}
                  activeDot={{ r: 5 }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        ) : birthsByYear.length > 0 ? (
          <ResponsiveContainer width="100%" height={215}>
            <LineChart data={birthsByYear} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E4E7F4" />
              <XAxis
                dataKey="year"
                tick={{ fontSize: 11, fill: '#334155' }}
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
                formatter={(value: any, name: any) => [fmt.format(Number(value) || 0), name]}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#D5D8EC',
                  borderRadius: 8,
                  fontSize: 12,
                  boxShadow: '0 6px 18px rgba(6, 72, 90, 0.12)',
                }}
              />
              <Legend
                verticalAlign="top"
                align="left"
                height={30}
                iconType="circle"
                iconSize={8}
                wrapperStyle={{ fontSize: 11, paddingBottom: 4 }}
              />
              <Line
                type="monotone"
                dataKey="total"
                name="Total naissances"
                stroke="#06485A"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#FFFFFF', strokeWidth: 2 }}
                activeDot={{ r: 5 }}
              />
              <Line
                type="monotone"
                dataKey="boys"
                name="Garçons (M)"
                stroke="#0879B9"
                strokeWidth={2}
                dot={{ r: 2.5, fill: '#0879B9' }}
              />
              <Line
                type="monotone"
                dataKey="girls"
                name="Filles (F)"
                stroke="#9566A8"
                strokeWidth={2}
                dot={{ r: 2.5, fill: '#9566A8' }}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-[215px] flex items-center justify-center text-xs text-[#5A647A]">
            Aucune naissance enregistrée sur la période sélectionnée
          </div>
        )}
      </div>
    </div>
  );
}
