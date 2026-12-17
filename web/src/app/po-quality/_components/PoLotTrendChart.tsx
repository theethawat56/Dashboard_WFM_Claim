"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { QualityGrade } from "@/types/poQuality";

export interface LotTrendPoint {
  po_id: number;
  po_code: string;
  po_date: string;
  label: string;
  quantity: number;
  claim_count: number;
  repair_count: number;
  claim_rate_pct: number;
  quality_grade: QualityGrade;
}

const BAR_COLOR: Record<QualityGrade, string> = {
  none: "#94a3b8",
  good: "#10b981",
  watch: "#f59e0b",
  warning: "#f97316",
  critical: "#ef4444",
};

interface Props {
  title: string;
  subtitle?: string;
  points: LotTrendPoint[];
  compact?: boolean;
  onSelectPo?: (poId: number) => void;
}

export function PoLotTrendChart({
  title,
  subtitle,
  points,
  compact = false,
  onSelectPo,
}: Props) {
  if (points.length === 0) return null;

  const maxRate = Math.max(10, ...points.map((p) => p.claim_rate_pct));
  const yMax = Math.ceil(maxRate / 5) * 5;

  const chart = (
    <div className={compact ? "h-52 w-full" : "h-64 w-full"}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={points}
          margin={{ top: 10, right: 16, left: 8, bottom: points.length > 7 ? 32 : 12 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "#475569" }}
            interval={0}
            angle={points.length > 7 ? -28 : 0}
            textAnchor={points.length > 7 ? "end" : "middle"}
            height={points.length > 7 ? 56 : 30}
          />
          <YAxis
            domain={[0, yMax]}
            tick={{ fontSize: 11, fill: "#64748b" }}
            tickFormatter={(v) => `${v}%`}
            width={42}
          />
          <ReferenceLine
            y={2}
            stroke="#10b981"
            strokeDasharray="4 4"
            strokeOpacity={0.75}
          />
          <ReferenceLine
            y={5}
            stroke="#f97316"
            strokeDasharray="4 4"
            strokeOpacity={0.85}
          />
          <Tooltip
            cursor={{ fill: "#f1f5f9" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as LotTrendPoint;
              return (
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
                  <p className="font-semibold text-slate-900">{p.po_code}</p>
                  <p className="text-slate-500">วันที่ PO: {p.po_date || "—"}</p>
                  <div className="mt-1.5 space-y-0.5 text-slate-700">
                    <p>
                      Claim Rate:{" "}
                      <span className="font-bold text-slate-900">
                        {p.claim_rate_pct.toFixed(2)}%
                      </span>
                    </p>
                    <p>
                      นำเข้า:{" "}
                      <span className="font-medium">
                        {p.quantity.toLocaleString("th-TH")}
                      </span>{" "}
                      ชิ้น
                    </p>
                    <p>
                      เคลม:{" "}
                      <span className="font-medium text-red-700">{p.claim_count}</span>{" "}
                      เคส · ซ่อม:{" "}
                      <span className="font-medium text-slate-700">{p.repair_count}</span>{" "}
                      เคส
                    </p>
                  </div>
                </div>
              );
            }}
          />
          <Bar
            dataKey="claim_rate_pct"
            radius={[4, 4, 0, 0]}
            maxBarSize={42}
            onClick={(barData) => {
              const poId = (barData as unknown as LotTrendPoint)?.po_id;
              if (poId && onSelectPo) onSelectPo(poId);
            }}
            className={onSelectPo ? "cursor-pointer" : undefined}
          >
            {points.map((entry) => (
              <Cell key={entry.po_id} fill={BAR_COLOR[entry.quality_grade]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );

  if (compact) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-3">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-900">{title}</p>
            {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-[10px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-emerald-500" /> ดี (&lt;2%)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-amber-500" /> เฝ้าระวัง (2–5%)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-orange-500" /> น่ากังวล (5–10%)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-red-500" /> วิกฤต (≥10%)
            </span>
          </div>
        </div>
        {chart}
      </div>
    );
  }

  return (
    <Card className="border-slate-200 bg-white">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold text-slate-900">
              {title}
            </CardTitle>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> ดี (&lt;2%)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> เฝ้าระวัง (2–5%)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-orange-500" /> น่ากังวล (5–10%)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> วิกฤต (≥10%)
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent>{chart}</CardContent>
    </Card>
  );
}
