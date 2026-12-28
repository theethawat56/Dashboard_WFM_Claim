"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  COMP_TYPE_META,
  COMP_TYPE_ORDER,
  type CompTypeBreakdownItem,
  type FactoryRecoveryRow,
} from "@/types/factoryRecovery";

function formatBaht(n: number): string {
  return `฿${Math.round(n).toLocaleString("th-TH")}`;
}

function shortFactoryName(name: string): string {
  const cleaned = name
    .replace(/\b(CO\.?,?\s*LTD\.?|LIMITED|PTE\.?\s*LTD\.?|GROUP|INTERNATIONAL|HOLDINGS|TRADING|IMPORT\s*&\s*EXPORT)\b/gi, "")
    .replace(/[.,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = cleaned || name;
  return base.length > 22 ? `${base.slice(0, 21)}…` : base;
}

export function CompTypeDonutChart({
  items,
  totalAmount,
}: {
  items: CompTypeBreakdownItem[];
  totalAmount: number;
}) {
  const data = items
    .filter((i) => i.amount > 0)
    .map((i) => ({
      name: COMP_TYPE_META[i.comp_type].label,
      value: i.amount,
      share: i.share_pct,
      cases: i.task_count,
      color: COMP_TYPE_META[i.comp_type].color,
    }));

  if (data.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-slate-400">
        ยังไม่มียอดชดเชยในช่วงเวลานี้
      </div>
    );
  }

  return (
    <div className="relative h-[200px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={56}
            outerRadius={82}
            paddingAngle={2}
            strokeWidth={0}
          >
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            formatter={(value) => [
              formatBaht(Number(Array.isArray(value) ? value[0] : (value ?? 0))),
              "มูลค่าที่ได้คืน",
            ]}
            contentStyle={{
              fontSize: "12px",
              borderRadius: "10px",
              borderColor: "#e2e8f0",
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[10px] font-medium text-slate-400">ได้คืนรวม</span>
        <span className="text-sm font-bold text-slate-900">
          {formatBaht(totalAmount)}
        </span>
      </div>
    </div>
  );
}

export function FactoryCompStackedChart({
  factories,
}: {
  factories: FactoryRecoveryRow[];
}) {
  const top = factories
    .filter((f) => f.recovered_amount > 0)
    .slice(0, 10)
    .map((f) => ({
      name: shortFactoryName(f.factory_name),
      fullName: f.factory_name,
      replacement: Math.round(f.by_type.replacement.amount),
      spare_parts: Math.round(f.by_type.spare_parts.amount),
      deduce: Math.round(f.by_type.deduce.amount),
      cost_refund: Math.round(f.by_type.cost_refund.amount),
      total: Math.round(f.recovered_amount),
    }));

  if (top.length === 0) {
    return (
      <div className="flex h-[260px] items-center justify-center text-xs text-slate-400">
        ยังไม่มีข้อมูลยอดที่ได้คืนจากโรงงานในช่วงเวลานี้
      </div>
    );
  }

  return (
    <div className="h-[290px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={top}
          layout="vertical"
          margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
          <XAxis
            type="number"
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickFormatter={(v) =>
              v >= 1000 ? `฿${Math.round(v / 1000)}k` : `฿${v}`
            }
          />
          <YAxis
            type="category"
            dataKey="name"
            width={150}
            tick={{ fontSize: 11, fill: "#334155" }}
          />
          <Tooltip
            formatter={(value, name) => {
              const key = String(name ?? "") as keyof typeof COMP_TYPE_META;
              const label = COMP_TYPE_META[key]?.label ?? String(name ?? "");
              return [
                formatBaht(Number(Array.isArray(value) ? value[0] : (value ?? 0))),
                label,
              ];
            }}
            labelFormatter={(_label, payload) => {
              const full = payload?.[0]?.payload?.fullName;
              return typeof full === "string" ? full : String(_label ?? "");
            }}
            contentStyle={{
              fontSize: "12px",
              borderRadius: "10px",
              borderColor: "#e2e8f0",
            }}
          />
          {COMP_TYPE_ORDER.map((ct) => (
            <Bar
              key={ct}
              dataKey={ct}
              stackId="comp"
              fill={COMP_TYPE_META[ct].color}
              radius={ct === "cost_refund" ? [0, 4, 4, 0] : [0, 0, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FactorySpeedChart({
  factories,
}: {
  factories: FactoryRecoveryRow[];
}) {
  const ranked = factories
    .filter((f) => f.timing.recovered_sample > 0 && f.timing.avg_days != null)
    .sort((a, b) => (a.timing.avg_days ?? 9999) - (b.timing.avg_days ?? 9999))
    .map((f) => ({
      name: shortFactoryName(f.factory_name),
      fullName: f.factory_name,
      avg: f.timing.avg_days ?? 0,
      median: f.timing.median_days ?? 0,
      min: f.timing.min_days ?? 0,
      max: f.timing.max_days ?? 0,
      sample: f.timing.recovered_sample,
    }));

  if (ranked.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-xs text-slate-400">
        ยังไม่มีเคสที่ได้คืนในช่วงเวลานี้
      </div>
    );
  }

  const chartHeight = Math.max(220, Math.min(360, ranked.length * 34 + 32));

  return (
    <div style={{ height: `${chartHeight}px` }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={ranked}
          layout="vertical"
          margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
          <XAxis
            type="number"
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickFormatter={(v) => `${v} วัน`}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={150}
            tick={{ fontSize: 11, fill: "#334155" }}
          />
          <Tooltip
            formatter={(value, name) => {
              const label = name === "avg" ? "เฉลี่ย (วัน)" : "มัธยฐาน (วัน)";
              return [`${Number(Array.isArray(value) ? value[0] : (value ?? 0)).toFixed(1)} วัน`, label];
            }}
            labelFormatter={(_label, payload) => {
              const p = payload?.[0]?.payload as
                | { fullName?: string; sample?: number; min?: number; max?: number }
                | undefined;
              if (!p?.fullName) return String(_label ?? "");
              return `${p.fullName} (${p.sample} เครื่อง · เร็วสุด ${p.min}–ช้าสุด ${p.max} วัน)`;
            }}
            contentStyle={{
              fontSize: "12px",
              borderRadius: "10px",
              borderColor: "#e2e8f0",
            }}
          />
          <Bar dataKey="avg" fill="#0f766e" radius={[0, 4, 4, 0]} barSize={10} />
          <Bar dataKey="median" fill="#94a3b8" radius={[0, 4, 4, 0]} barSize={10} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
