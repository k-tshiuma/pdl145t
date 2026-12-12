import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';

export interface DonutSlice {
  name: string;
  value: number;
  color?: string;
}

// Reference Image 1 harmonious Purple / Mauve / Lavender / Warm Sand palette
const DEFAULT_DONUT_PALETTE = [
  '#9566A8', // Mauve / Purple (primary accent)
  '#4A1D6B', // Deep Plum
  '#C8A895', // Warm Sand (matches Image 1 Europe slice)
  '#A84A84', // Dusty Berry / Rose
  '#C9B2D9', // Soft Lavender
  '#0879B9', // Medium Blue accent
  '#06485A', // Deep Teal
];

const fmt = new Intl.NumberFormat('fr-FR');

interface DonutCardProps {
  title: string;
  subtitle?: string;
  data: DonutSlice[];
  colors?: string[];
  headerRight?: React.ReactNode;
  emptyMessage?: string;
}

export default function DonutCard({
  title,
  subtitle,
  data,
  colors = DEFAULT_DONUT_PALETTE,
  headerRight,
  emptyMessage = 'Aucune donnée pour ce filtre',
}: DonutCardProps) {
  const nonZero = data.filter((d) => d.value > 0);
  const total = nonZero.reduce((acc, d) => acc + d.value, 0);

  const renderLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent }: any) => {
    if (percent < 0.075) return null;
    const RADIAN = Math.PI / 180;
    const radius = innerRadius + (outerRadius - innerRadius) * 0.54;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);
    return (
      <text
        x={x}
        y={y}
        fill="#FFFFFF"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={10.5}
        fontWeight={700}
      >
        {`${(percent * 100).toFixed(1)}%`}
      </text>
    );
  };

  return (
    <div className="bg-white rounded-xl border border-[#D5D8EC] shadow-xs p-4 flex flex-col h-full">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-[#1B2432] leading-snug truncate">{title}</h3>
          {subtitle && <p className="text-[11px] text-[#5A647A] truncate mt-0.5">{subtitle}</p>}
        </div>
        {headerRight && <div className="shrink-0">{headerRight}</div>}
      </div>

      {total === 0 ? (
        <div className="flex-1 min-h-[195px] flex items-center justify-center text-xs text-[#5A647A]">
          {emptyMessage}
        </div>
      ) : (
        <div className="flex-1 flex flex-col sm:flex-row items-center gap-2 min-h-[195px]">
          <div className="w-full sm:w-[56%] h-[190px] relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={nonZero}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="42%"
                  outerRadius="86%"
                  paddingAngle={1.5}
                  labelLine={false}
                  label={renderLabel}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                >
                  {nonZero.map((entry, idx) => (
                    <Cell key={entry.name} fill={entry.color ?? colors[idx % colors.length]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: any, name: any) => {
                    const num = Number(value) || 0;
                    const pct = total > 0 ? ((num / total) * 100).toFixed(1) : '0.0';
                    return [`${fmt.format(num)} (${pct}%)`, name];
                  }}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#D5D8EC',
                    borderRadius: 8,
                    fontSize: 12,
                    boxShadow: '0 6px 18px rgba(6, 72, 90, 0.12)',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            {/* Subtle centered total inside donut ring */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[13px] font-bold text-[#1B2432] leading-none">{fmt.format(total)}</span>
              <span className="text-[9.5px] text-[#5A647A] uppercase tracking-wider mt-0.5">Total</span>
            </div>
          </div>

          {/* Right-side dot legend (Reference Image 1 style) */}
          <div className="w-full sm:w-[44%] flex flex-col gap-1.5 pr-1">
            {nonZero.map((entry, idx) => {
              const color = entry.color ?? colors[idx % colors.length];
              const pct = total > 0 ? ((entry.value / total) * 100).toFixed(1) : '0.0';
              return (
                <div key={entry.name} className="flex items-center justify-between gap-1.5 text-[11.5px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="text-[#1B2432] truncate" title={entry.name}>
                      {entry.name}
                    </span>
                  </div>
                  <span className="font-semibold text-[#5A647A] shrink-0 tabular-nums">{pct}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
