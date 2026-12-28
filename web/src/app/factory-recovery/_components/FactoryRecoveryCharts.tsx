"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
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
  type MonthlyRecoveryTrend,
  type WeeklyRecoverySummary,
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

function shortMonthLabel(ym: string): string {
  const [y, m] = ym.split("-");
  const names = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const idx = Number(m) - 1;
  if (idx >= 0 && idx < 12) return `${names[idx]} ${String(y).slice(-2)}`;
  return ym;
}

export function MonthlyFlowAndBacklogChart({
  trends,
}: {
  trends: MonthlyRecoveryTrend[];
}) {
  if (trends.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-xs text-slate-400">
        ยังไม่มีข้อมูลรายเดือนในช่วงเวลานี้
      </div>
    );
  }

  const data = trends.map((t) => ({
    ...t,
    label: shortMonthLabel(t.month),
  }));

  return (
    <div className="h-[250px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} />
          <YAxis yAxisId="left" tick={{ fontSize: 11, fill: "#64748b" }} allowDecimals={false} />
          <YAxis
            yAxisId="right"
            orientation="right"
            tick={{ fontSize: 11, fill: "#e11d48" }}
            allowDecimals={false}
          />
          <Tooltip
            formatter={(value, name) => {
              const v = Number(Array.isArray(value) ? value[0] : (value ?? 0));
              if (name === "requested_cases") return [`${v} เครื่อง`, "งานเข้า / ขอเคลมใหม่"];
              if (name === "recovered_cases") return [`${v} เครื่อง`, "ได้คืนจริงในเดือนนี้"];
              if (name === "open_over_90d") return [`${v} เครื่อง`, "ค้างสะสม >90 วัน (สิ้นเดือน)"];
              return [String(v), String(name)];
            }}
            contentStyle={{
              fontSize: "12px",
              borderRadius: "10px",
              borderColor: "#e2e8f0",
            }}
          />
          <Bar
            yAxisId="left"
            dataKey="requested_cases"
            fill="#cbd5e1"
            radius={[4, 4, 0, 0]}
            barSize={14}
          />
          <Bar
            yAxisId="left"
            dataKey="recovered_cases"
            fill="#10b981"
            radius={[4, 4, 0, 0]}
            barSize={14}
          />
          <Line
            yAxisId="right"
            type="monotone"
            dataKey="open_over_90d"
            stroke="#e11d48"
            strokeWidth={2}
            dot={{ r: 3, fill: "#e11d48" }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MonthlyQualityTrendChart({
  trends,
  mode,
}: {
  trends: MonthlyRecoveryTrend[];
  mode: "value" | "speed";
}) {
  const data = trends
    .filter((t) =>
      mode === "value"
        ? t.value_recovery_pct != null || t.high_value_mix_pct != null
        : t.median_days_to_recover != null || t.avg_days_to_recover != null
    )
    .map((t) => ({
      ...t,
      label: shortMonthLabel(t.month),
    }));

  if (data.length === 0) {
    return (
      <div className="flex h-[250px] items-center justify-center text-xs text-slate-400">
        ยังไม่มีเคสที่ปิดได้ในช่วงเวลานี้สำหรับสร้างกราฟเทรนด์
      </div>
    );
  }

  return (
    <div className="h-[250px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} />
          <YAxis
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickFormatter={(v) => (mode === "value" ? `${v}%` : `${v} วัน`)}
          />
          <Tooltip
            formatter={(value, name) => {
              const v = Number(Array.isArray(value) ? value[0] : (value ?? 0));
              if (name === "value_recovery_pct") return [`${v.toFixed(1)}%`, "อัตราได้คืนเทียบต้นทุน (เคสที่ปิด)"];
              if (name === "high_value_mix_pct") return [`${v.toFixed(1)}%`, "สัดส่วนของมูลค่าสูง (เครื่อง/หักยอด/คืนเงิน)"];
              if (name === "avg_days_to_recover") return [`${v.toFixed(1)} วัน`, "ระยะเวลาเฉลี่ย"];
              if (name === "median_days_to_recover") return [`${v.toFixed(1)} วัน`, "มัธยฐาน"];
              return [String(v), String(name)];
            }}
            contentStyle={{
              fontSize: "12px",
              borderRadius: "10px",
              borderColor: "#e2e8f0",
            }}
          />
          {mode === "value" ? (
            <>
              <Bar
                dataKey="high_value_mix_pct"
                fill="#ede9fe"
                stroke="#8b5cf6"
                radius={[4, 4, 0, 0]}
                barSize={18}
              />
              <Line
                type="monotone"
                dataKey="value_recovery_pct"
                stroke="#2563eb"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: "#2563eb" }}
              />
            </>
          ) : (
            <>
              <Bar
                dataKey="avg_days_to_recover"
                fill="#ccfbf1"
                stroke="#0f766e"
                radius={[4, 4, 0, 0]}
                barSize={18}
              />
              <Line
                type="monotone"
                dataKey="median_days_to_recover"
                stroke="#0f766e"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: "#0f766e" }}
              />
            </>
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function shortWeekTick(weekStart: string): string {
  const [, m, d] = weekStart.split("-");
  const names = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const idx = Number(m) - 1;
  if (idx >= 0 && idx < 12) return `${Number(d)} ${names[idx]}`;
  return weekStart.slice(5);
}

export function WeeklyComparisonChart({
  weeks,
  selectedWeekStart,
  onSelectWeek,
}: {
  weeks: WeeklyRecoverySummary[];
  selectedWeekStart: string;
  onSelectWeek?: (weekStart: string) => void;
}) {
  const data = weeks.map((w) => ({
    ...w,
    label: shortWeekTick(w.week_start),
    isSelected: w.week_start === selectedWeekStart,
  }));

  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center text-xs text-slate-400">
        ยังไม่มีข้อมูลรายสัปดาห์
      </div>
    );
  }

  return (
    <div className="h-[250px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
          onClick={(state) => {
            const payload = state?.activePayload?.[0]?.payload as
              | { week_start?: string }
              | undefined;
            if (payload?.week_start && onSelectWeek) {
              onSelectWeek(payload.week_start);
            }
          }}
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} />
          <YAxis yAxisId="left" tick={{ fontSize: 11, fill: "#64748b" }} allowDecimals={false} />
          <YAxis
            yAxisId="right"
            orientation="right"
            tick={{ fontSize: 11, fill: "#2563eb" }}
            tickFormatter={(v) => (v >= 1000 ? `฿${Math.round(v / 1000)}k` : `฿${v}`)}
          />
          <Tooltip
            formatter={(value, name) => {
              const v = Number(Array.isArray(value) ? value[0] : (value ?? 0));
              if (name === "opened_cases") return [`${v} เครื่อง`, "งานเข้าใหม่"];
              if (name === "recovered_cases") return [`${v} เครื่อง`, "เคลมได้คืน"];
              if (name === "recovered_amount") return [formatBaht(v), "ยอดที่ได้คืน"];
              return [String(v), String(name)];
            }}
            labelFormatter={(_label, payload) => {
              const p = payload?.[0]?.payload as WeeklyRecoverySummary | undefined;
              if (!p) return String(_label ?? "");
              return `สัปดาห์ ${p.week_start} ถึง ${p.week_end}`;
            }}
            contentStyle={{
              fontSize: "12px",
              borderRadius: "10px",
              borderColor: "#e2e8f0",
            }}
          />
          <Bar
            yAxisId="left"
            dataKey="opened_cases"
            radius={[4, 4, 0, 0]}
            barSize={13}
            cursor="pointer"
          >
            {data.map((entry) => (
              <Cell
                key={`open-${entry.week_start}`}
                fill={entry.isSelected ? "#64748b" : "#cbd5e1"}
              />
            ))}
          </Bar>
          <Bar
            yAxisId="left"
            dataKey="recovered_cases"
            radius={[4, 4, 0, 0]}
            barSize={13}
            cursor="pointer"
          >
            {data.map((entry) => (
              <Cell
                key={`rec-${entry.week_start}`}
                fill={entry.isSelected ? "#059669" : "#34d399"}
              />
            ))}
          </Bar>
          <Line
            yAxisId="right"
            type="monotone"
            dataKey="recovered_amount"
            stroke="#2563eb"
            strokeWidth={2}
            dot={{ r: 3, fill: "#2563eb" }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
