import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { PyramidRow } from '../services/api';

const fmt = new Intl.NumberFormat('fr-FR');

function PyramidTooltip({ active, payload, label }: any) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  const total = (row?.maleRaw ?? 0) + (row?.female ?? 0);
  return (
    <div className="bg-white border border-[#D5D8EC] p-3 shadow-md rounded-lg text-xs">
      <p className="font-bold text-[#1B2432] mb-1.5">Tranche d'âge : {label} ans</p>
      <div className="flex justify-between gap-4 text-[#06485A]">
        <span>Hommes / Garçons :</span>
        <span className="font-bold tabular-nums">{fmt.format(row?.maleRaw ?? 0)}</span>
      </div>
      <div className="flex justify-between gap-4 text-[#9566A8]">
        <span>Femmes / Filles :</span>
        <span className="font-bold tabular-nums">{fmt.format(row?.female ?? 0)}</span>
      </div>
      <div className="flex justify-between gap-4 border-t border-[#E9EAF7] mt-1.5 pt-1 text-[#1B2432]">
        <span>Total tranche :</span>
        <span className="font-bold tabular-nums">{fmt.format(total)}</span>
      </div>
    </div>
  );
}

export default function AgePyramid({ data }: { data: PyramidRow[] }) {
  const hasValues = data && data.some((d) => d.maleRaw > 0 || d.female > 0);
  if (!hasValues) {
    return (
      <div className="h-[265px] flex items-center justify-center text-xs text-[#5A647A]">
        Aucune donnée d'âge disponible pour ce filtre
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={265}>
      <BarChart data={data} layout="vertical" margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E4E7F4" />
        <XAxis
          type="number"
          tickFormatter={(value) => fmt.format(Math.abs(value))}
          tick={{ fontSize: 11, fill: '#5A647A' }}
          axisLine={{ stroke: '#CBD5E1' }}
          tickLine={false}
        />
        <YAxis
          dataKey="ageGroup"
          type="category"
          axisLine={false}
          tickLine={false}
          tick={{ fontSize: 11, fontWeight: 600, fill: '#1B2432' }}
          width={48}
        />
        <Tooltip content={<PyramidTooltip />} cursor={{ fill: '#F5F6FC' }} />
        <Legend
          verticalAlign="top"
          align="left"
          height={30}
          iconType="circle"
          iconSize={8}
          wrapperStyle={{ fontSize: 11 }}
        />
        <Bar dataKey="male" name="Hommes (M)" fill="#06485A" stackId="stack" radius={[3, 0, 0, 3]} />
        <Bar dataKey="female" name="Femmes (F)" fill="#9566A8" stackId="stack" radius={[0, 3, 3, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
