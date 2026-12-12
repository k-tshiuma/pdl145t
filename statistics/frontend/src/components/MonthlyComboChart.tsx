import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import type { MonthlyTrendRow } from '../services/api';

const fmt = new Intl.NumberFormat('fr-FR');

export default function MonthlyComboChart({ data }: { data: MonthlyTrendRow[] }) {
  if (!data || data.length === 0) {
    return (
      <div className="h-[260px] flex items-center justify-center text-xs text-[#5A647A]">
        Aucune donnée mensuelle disponible pour ce filtre
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={265}>
      <ComposedChart data={data} margin={{ top: 10, right: 14, left: -16, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E4E7F4" />
        <XAxis
          dataKey="month"
          tick={{ fontSize: 10.5, fill: '#5A647A' }}
          axisLine={{ stroke: '#CBD5E1' }}
          tickLine={false}
          interval="preserveStartEnd"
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
          wrapperStyle={{ fontSize: 11 }}
        />
        <Bar dataKey="total" name="Total mensuel" fill="#06485A" radius={[3, 3, 0, 0]} maxBarSize={22} />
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
      </ComposedChart>
    </ResponsiveContainer>
  );
}
