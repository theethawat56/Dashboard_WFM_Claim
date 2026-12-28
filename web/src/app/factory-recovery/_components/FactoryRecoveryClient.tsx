"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Hourglass,
  MessageSquare,
  PackageCheck,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import type { CompType } from "@/types/dashboard";
import {
  COMP_TYPE_META,
  COMP_TYPE_ORDER,
  type FactoryRecoveryResponse,
  type FactoryRecoveryRow,
  type RecoveryCaseTimelineRow,
  type RecoveryRange,
} from "@/types/factoryRecovery";
import {
  CompTypeDonutChart,
  FactoryCompStackedChart,
  FactorySpeedChart,
  MonthlyFlowAndBacklogChart,
  MonthlyQualityTrendChart,
} from "./FactoryRecoveryCharts";
import { CaseNegotiationModal } from "./CaseNegotiationModal";
import { WeeklyComparisonPanel } from "./WeeklyComparisonPanel";

function formatBaht(n: number): string {
  return `฿${Math.round(n).toLocaleString("th-TH")}`;
}

function formatPct(n: number): string {
  return `${n.toFixed(1)}%`;
}

function formatDays(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return Number.isInteger(n) ? `${n} วัน` : `${n.toFixed(1)} วัน`;
}

function recoveryColor(pct: number): string {
  if (pct >= 80) return "text-emerald-700";
  if (pct >= 40) return "text-amber-700";
  if (pct > 0) return "text-orange-700";
  return "text-slate-400";
}

function recoveryBarColor(pct: number): string {
  if (pct >= 80) return "bg-emerald-500";
  if (pct >= 40) return "bg-amber-500";
  if (pct > 0) return "bg-orange-500";
  return "bg-slate-200";
}

const RANGE_OPTIONS: { value: RecoveryRange; label: string }[] = [
  { value: "all", label: "ทั้งหมด" },
  { value: "2026", label: "ปี 2026" },
  { value: "90d", label: "90 วันล่าสุด" },
  { value: "30d", label: "30 วันล่าสุด" },
];

type SortKey =
  | "recovered_amount"
  | "requested_cases"
  | "recovery_case_pct"
  | "waiting_cases"
  | "fastest_avg"
  | "longest_waiting";

type TimelineFilter =
  | "all"
  | "recovered"
  | "waiting"
  | "d0_30"
  | "d31_60"
  | "d61_90"
  | "d90_plus"
  | "rejected";

type TimelineSort =
  | "opened_desc"
  | "recovered_desc"
  | "duration_desc"
  | "duration_asc"
  | "waiting_desc";

export function FactoryRecoveryClient({
  initialData,
}: {
  initialData: FactoryRecoveryResponse;
}) {
  const [data, setData] = useState<FactoryRecoveryResponse>(initialData);
  const [range, setRange] = useState<RecoveryRange>(initialData.range);
  const [loading, setLoading] = useState(false);
  const [viewMode, setViewMode] = useState<"weekly" | "factories" | "timeline" | "batches">("factories");
  const [selectedType, setSelectedType] = useState<CompType | "all">("all");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("recovered_amount");
  const [expandedFactory, setExpandedFactory] = useState<string | null>(
    initialData.factories[0]?.factory_id ?? null
  );
  const [factorySubTab, setFactorySubTab] = useState<
    Record<string, "models" | "timeline" | "batches">
  >({});

  // Timeline filters
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("all");
  const [timelineFactory, setTimelineFactory] = useState<string>("all");
  const [timelineSort, setTimelineSort] = useState<TimelineSort>("opened_desc");
  const [timelineLimit, setTimelineLimit] = useState<number>(60);
  const [trendMode, setTrendMode] = useState<"value" | "speed">("value");
  const [activeCaseRow, setActiveCaseRow] = useState<RecoveryCaseTimelineRow | null>(null);

  async function refreshCurrentRange() {
    const res = await fetch(`/api/dashboard/factory-recovery?range=${range}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const json = (await res.json()) as FactoryRecoveryResponse;
      setData(json);
    }
  }

  async function handleRangeChange(next: RecoveryRange) {
    setRange(next);
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard/factory-recovery?range=${next}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as FactoryRecoveryResponse;
        setData(json);
        setExpandedFactory(json.factories[0]?.factory_id ?? null);
      }
    } finally {
      setLoading(false);
    }
  }

  function jumpToAging(bucket: TimelineFilter, factoryId = "all") {
    setTimelineFilter(bucket);
    setTimelineFactory(factoryId);
    setTimelineSort("waiting_desc");
    setTimelineLimit(60);
    setViewMode("timeline");
    document.getElementById("recovery-detail-section")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  const timelineByFactory = useMemo(() => {
    const map = new Map<string, RecoveryCaseTimelineRow[]>();
    for (const row of data.timeline) {
      const arr = map.get(row.factory_id);
      if (arr) arr.push(row);
      else map.set(row.factory_id, [row]);
    }
    return map;
  }, [data.timeline]);

  const filteredFactories = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.factories.filter((f) => {
      if (
        selectedType !== "all" &&
        f.by_type[selectedType].amount <= 0 &&
        f.by_type[selectedType].cases <= 0
      ) {
        return false;
      }
      if (!q) return true;
      if (f.factory_name.toLowerCase().includes(q)) return true;
      return f.models.some(
        (m) =>
          m.sku.toLowerCase().includes(q) ||
          m.product_name.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === "requested_cases") {
        return b.requested_cases - a.requested_cases || b.recovered_amount - a.recovered_amount;
      }
      if (sortBy === "recovery_case_pct") {
        return b.recovery_case_pct - a.recovery_case_pct || b.recovered_amount - a.recovered_amount;
      }
      if (sortBy === "waiting_cases") {
        return b.waiting_cases - a.waiting_cases || b.requested_cases - a.requested_cases;
      }
      if (sortBy === "fastest_avg") {
        const av = a.timing.avg_days ?? Number.POSITIVE_INFINITY;
        const bv = b.timing.avg_days ?? Number.POSITIVE_INFINITY;
        return av - bv || b.recovered_cases - a.recovered_cases;
      }
      if (sortBy === "longest_waiting") {
        const av = a.timing.avg_waiting_days ?? -1;
        const bv = b.timing.avg_waiting_days ?? -1;
        return bv - av || b.waiting_cases - a.waiting_cases;
      }
      return b.recovered_amount - a.recovered_amount || b.requested_cases - a.requested_cases;
    });
  }, [data.factories, query, selectedType, sortBy]);

  const filteredTimeline = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.timeline.filter((row) => {
      if (timelineFactory !== "all" && row.factory_id !== timelineFactory) return false;
      if (selectedType !== "all" && !row.comp_types.includes(selectedType)) return false;

      if (timelineFilter === "recovered" && row.status !== "recovered") return false;
      if (timelineFilter === "rejected" && row.status !== "rejected") return false;
      if (
        timelineFilter === "waiting" &&
        row.status !== "waiting" &&
        row.status !== "proposed"
      ) {
        return false;
      }
      if (
        timelineFilter === "d0_30" ||
        timelineFilter === "d31_60" ||
        timelineFilter === "d61_90" ||
        timelineFilter === "d90_plus"
      ) {
        if (row.status !== "waiting" && row.status !== "proposed") return false;
        const w = row.days_waiting;
        if (w == null) return false;
        if (timelineFilter === "d0_30" && w > 30) return false;
        if (timelineFilter === "d31_60" && (w <= 30 || w > 60)) return false;
        if (timelineFilter === "d61_90" && (w <= 60 || w > 90)) return false;
        if (timelineFilter === "d90_plus" && w <= 90) return false;
      }

      if (!q) return true;
      return (
        row.task_number.toLowerCase().includes(q) ||
        row.related_task_numbers.some((tn) => tn.toLowerCase().includes(q)) ||
        row.factory_name.toLowerCase().includes(q) ||
        row.sku.toLowerCase().includes(q) ||
        row.product_name.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (timelineSort === "recovered_desc") {
        return (
          (b.recovered_on ?? "").localeCompare(a.recovered_on ?? "") ||
          (b.opened_on ?? "").localeCompare(a.opened_on ?? "")
        );
      }
      if (timelineSort === "duration_desc") {
        const da = a.days_to_recover ?? a.days_waiting ?? -1;
        const db = b.days_to_recover ?? b.days_waiting ?? -1;
        return db - da;
      }
      if (timelineSort === "duration_asc") {
        const da = a.days_to_recover ?? Number.POSITIVE_INFINITY;
        const db = b.days_to_recover ?? Number.POSITIVE_INFINITY;
        return da - db;
      }
      if (timelineSort === "waiting_desc") {
        const wa = a.days_waiting ?? -1;
        const wb = b.days_waiting ?? -1;
        return wb - wa || (b.opened_on ?? "").localeCompare(a.opened_on ?? "");
      }
      return (
        (b.opened_on ?? "").localeCompare(a.opened_on ?? "") ||
        b.task_number.localeCompare(a.task_number)
      );
    });
  }, [data.timeline, query, selectedType, timelineFactory, timelineFilter, timelineSort]);

  const allBatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const flat = data.factories.flatMap((f) =>
      f.batches.map((b) => ({
        ...b,
        factory_id: f.factory_id,
        factory_name: f.factory_name,
      }))
    );
    return flat
      .filter((b) => {
        if (selectedType !== "all" && b.comp_type !== selectedType) return false;
        if (!q) return true;
        return (
          b.factory_name.toLowerCase().includes(q) ||
          b.sku.toLowerCase().includes(q) ||
          b.product_name.toLowerCase().includes(q) ||
          (b.note ?? "").toLowerCase().includes(q) ||
          b.task_numbers.some((tn) => tn.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  }, [data.factories, query, selectedType]);

  const topWaitingFactories = useMemo(
    () =>
      [...data.factories]
        .filter((f) => f.waiting_cases > 0)
        .sort(
          (a, b) =>
            b.timing.aging.d90_plus - a.timing.aging.d90_plus ||
            b.waiting_cases - a.waiting_cases
        )
        .slice(0, 6),
    [data.factories]
  );

  const { totals, timing } = data;
  const totalAgingCount =
    timing.aging.d0_30 +
    timing.aging.d31_60 +
    timing.aging.d61_90 +
    timing.aging.d90_plus;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              กลับหน้าหลัก
            </Link>
            <div>
              <h1 className="text-base font-bold text-slate-900 sm:text-lg">
                สรุปยอดขอเคลมโรงงาน &amp; Performance การขอคืน
              </h1>
              <p className="text-[11px] text-slate-500">
                วัดจำนวนเครื่องจริงที่ขอเคลม อัตราได้คืน ประเภทการชดเชย และระยะเวลาตั้งแต่งานเข้าจนได้คืน (ณ {data.as_of_date})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setViewMode("weekly");
                document.getElementById("recovery-detail-section")?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
            >
              <CalendarDays className="h-3.5 w-3.5" />
              เทียบรายสัปดาห์
            </button>

            <Link
              href="/po-quality"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
            >
              <PackageCheck className="h-3.5 w-3.5" />
              คุณภาพล็อต PO
            </Link>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleRangeChange(opt.value)}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    range === opt.value
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {loading && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-700">
            กำลังอัปเดตข้อมูลช่วงเวลา...
          </div>
        )}

        {/* Row 1: 4 Executive KPI Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Card 1: Requested */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              ไปขอเคลมจากโรงงานแล้ว (เครื่องจริง)
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900">
                {totals.requested_cases.toLocaleString("th-TH")}
              </span>
              <span className="text-xs font-medium text-slate-500">เครื่อง</span>
            </div>
            <div className="mt-1 text-xs text-slate-600">
              มูลค่าต้นทุนที่ขอเคลม{" "}
              <span className="font-semibold text-slate-900">
                {formatBaht(totals.requested_value)}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                ได้คืน {totals.recovered_cases.toLocaleString("th-TH")}
              </span>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                รอคืน {totals.waiting_cases.toLocaleString("th-TH")}
              </span>
              {totals.rejected_cases > 0 && (
                <span className="rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
                  ปฏิเสธ {totals.rejected_cases.toLocaleString("th-TH")}
                </span>
              )}
            </div>
          </div>

          {/* Card 2: Recovered Amount */}
          <div className="rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-emerald-700">
              ได้คืนจากโรงงานแล้ว (ยอดจริง)
            </div>
            <div className="mt-1.5 text-2xl font-bold text-emerald-700">
              {formatBaht(totals.recovered_amount)}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              ครอบคลุม{" "}
              <span className="font-semibold text-slate-900">
                {totals.recovered_cases.toLocaleString("th-TH")} เครื่อง
              </span>{" "}
              · บันทึก {totals.batch_count.toLocaleString("th-TH")} รายการ
            </div>
            <div className="mt-2.5 text-[11px] text-slate-500">
              จากทั้งหมด {data.factories.length} โรงงานที่เคยส่งเคลม
            </div>
          </div>

          {/* Card 3: Recovery Rate (%) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              อัตราได้คืนแล้วกี่เปอร์เซ็นต์
            </div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <div>
                <span className={`text-2xl font-bold ${recoveryColor(totals.recovery_case_pct)}`}>
                  {formatPct(totals.recovery_case_pct)}
                </span>
                <span className="ml-1.5 text-xs text-slate-500">ตามจำนวนเครื่อง</span>
              </div>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${recoveryBarColor(totals.recovery_case_pct)}`}
                style={{ width: `${Math.min(100, totals.recovery_case_pct)}%` }}
              />
            </div>
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-slate-500">เทียบมูลค่าต้นทุนที่ขอเคลม</span>
              <span className="font-semibold text-slate-800">
                {formatPct(totals.recovery_value_pct)}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-indigo-500"
                style={{ width: `${Math.min(100, totals.recovery_value_pct)}%` }}
              />
            </div>
          </div>

          {/* Card 4: Recovery Speed KPI (NEW!) */}
          <div className="rounded-xl border border-teal-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-teal-800">
              <span>ระยะเวลางานเข้า → ได้คืน</span>
              <Clock className="h-3.5 w-3.5 text-teal-600" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900">
                {timing.avg_days != null ? timing.avg_days.toFixed(1) : "—"}
              </span>
              <span className="text-xs font-medium text-slate-500">วัน (เฉลี่ย)</span>
            </div>
            <div className="mt-1 text-xs text-slate-600">
              มัธยฐาน{" "}
              <span className="font-semibold text-slate-900">
                {formatDays(timing.median_days)}
              </span>{" "}
              · ช่วง{" "}
              <span className="font-medium text-slate-800">
                {timing.min_days != null && timing.max_days != null
                  ? `${timing.min_days}–${timing.max_days} วัน`
                  : "—"}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                ที่ยังรออยู่ค้างเฉลี่ย {formatDays(timing.avg_waiting_days)}
              </span>
              {timing.responded_sample > 0 && timing.avg_days_from_responded != null && (
                <span
                  title={`จากเคสที่มีวันโรงงานตอบในพอร์ทัล ${timing.responded_sample} เครื่อง`}
                  className="rounded-full bg-teal-50 px-2 py-0.5 font-medium text-teal-700"
                >
                  ตอบพอร์ทัล → คืน {formatDays(timing.avg_days_from_responded)}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Row 2 (NEW): Performance Speed Ranking + Waiting Aging */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Factory Speed Ranking (Avg / Median / Min-Max) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Clock className="h-4 w-4 text-teal-600" />
                  อันดับความเร็วการขอคืนรายโรงงาน (วันงานเข้า → วันได้คืน)
                </h2>
                <p className="text-[11px] text-slate-500">
                  เรียงจากโรงงานที่ได้คืนเร็วที่สุดไปช้าที่สุด (นับจากวันเปิดเคสแรกสุดของเครื่องนั้นจนถึงวันที่บันทึกได้คืน)
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-600">
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-teal-700" />
                  เฉลี่ย (วัน)
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" />
                  มัธยฐาน (วัน)
                </span>
              </div>
            </div>

            <div className="mt-3">
              <FactorySpeedChart factories={data.factories} />
            </div>

            {/* Compact Speed Table */}
            <div className="mt-3 overflow-x-auto rounded-lg border border-slate-100">
              <table className="w-full min-w-[540px] text-left text-[11px]">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-2.5 py-2">โรงงาน</th>
                    <th className="px-2.5 py-2 text-right">ได้คืน (เครื่อง)</th>
                    <th className="px-2.5 py-2 text-right">เฉลี่ย</th>
                    <th className="px-2.5 py-2 text-right">มัธยฐาน</th>
                    <th className="px-2.5 py-2 text-right">เร็วสุด–ช้าสุด</th>
                    <th className="px-2.5 py-2 text-right">ยังค้างเฉลี่ย</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...data.factories]
                    .filter((f) => f.timing.recovered_sample > 0 || f.timing.waiting_sample > 0)
                    .sort((a, b) => {
                      const av = a.timing.avg_days ?? Number.POSITIVE_INFINITY;
                      const bv = b.timing.avg_days ?? Number.POSITIVE_INFINITY;
                      return av - bv || b.waiting_cases - a.waiting_cases;
                    })
                    .map((f) => (
                      <tr key={f.factory_id} className="hover:bg-slate-50/70">
                        <td className="max-w-[200px] truncate px-2.5 py-1.5 font-medium text-slate-900">
                          {f.factory_name}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-slate-700">
                          {f.timing.recovered_sample}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-bold text-teal-700">
                          {formatDays(f.timing.avg_days)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-medium text-slate-700">
                          {formatDays(f.timing.median_days)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-slate-500">
                          {f.timing.min_days != null && f.timing.max_days != null
                            ? `${f.timing.min_days}–${f.timing.max_days} วัน`
                            : "—"}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-medium text-amber-700">
                          {f.waiting_cases > 0
                            ? `${formatDays(f.timing.avg_waiting_days)} (${f.waiting_cases})`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Waiting Aging Breakdown */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Hourglass className="h-4 w-4 text-amber-600" />
                  อายุเคสที่ยังรอคืน (Waiting Aging)
                </h2>
                <p className="text-[11px] text-slate-500">
                  คลิกที่ช่วงอายุเพื่อเปิดดูรายเคสที่ค้างอยู่ในช่วงนั้นทันที
                </p>
              </div>
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
                รอคืน {totals.waiting_cases.toLocaleString("th-TH")} เครื่อง
              </span>
            </div>

            {/* Aging Stacked Bar */}
            <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
              {totalAgingCount > 0 && (
                <>
                  <div
                    className="bg-sky-500"
                    style={{ width: `${(timing.aging.d0_30 * 100) / totalAgingCount}%` }}
                    title={`≤30 วัน: ${timing.aging.d0_30} เครื่อง`}
                  />
                  <div
                    className="bg-amber-400"
                    style={{ width: `${(timing.aging.d31_60 * 100) / totalAgingCount}%` }}
                    title={`31–60 วัน: ${timing.aging.d31_60} เครื่อง`}
                  />
                  <div
                    className="bg-orange-500"
                    style={{ width: `${(timing.aging.d61_90 * 100) / totalAgingCount}%` }}
                    title={`61–90 วัน: ${timing.aging.d61_90} เครื่อง`}
                  />
                  <div
                    className="bg-rose-600"
                    style={{ width: `${(timing.aging.d90_plus * 100) / totalAgingCount}%` }}
                    title={`>90 วัน: ${timing.aging.d90_plus} เครื่อง`}
                  />
                </>
              )}
            </div>

            {/* 4 Clickable Aging Cards */}
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {(
                [
                  {
                    key: "d0_30" as const,
                    label: "≤ 30 วัน",
                    count: timing.aging.d0_30,
                    dot: "bg-sky-500",
                    box: "border-sky-200 bg-sky-50/50 hover:bg-sky-50",
                    num: "text-sky-800",
                  },
                  {
                    key: "d31_60" as const,
                    label: "31–60 วัน",
                    count: timing.aging.d31_60,
                    dot: "bg-amber-400",
                    box: "border-amber-200 bg-amber-50/50 hover:bg-amber-50",
                    num: "text-amber-800",
                  },
                  {
                    key: "d61_90" as const,
                    label: "61–90 วัน",
                    count: timing.aging.d61_90,
                    dot: "bg-orange-500",
                    box: "border-orange-200 bg-orange-50/50 hover:bg-orange-50",
                    num: "text-orange-800",
                  },
                  {
                    key: "d90_plus" as const,
                    label: "> 90 วัน",
                    count: timing.aging.d90_plus,
                    dot: "bg-rose-600",
                    box: "border-rose-200 bg-rose-50/60 hover:bg-rose-50",
                    num: "text-rose-700",
                  },
                ]
              ).map((b) => {
                const pct =
                  totalAgingCount > 0 ? Math.round((b.count * 1000) / totalAgingCount) / 10 : 0;
                return (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => jumpToAging(b.key)}
                    className={`rounded-lg border p-3 text-left transition ${b.box}`}
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                      <span className="flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${b.dot}`} />
                        {b.label}
                      </span>
                      <span className="text-[11px] text-slate-500">{pct.toFixed(1)}%</span>
                    </div>
                    <div className={`mt-1 text-xl font-bold ${b.num}`}>
                      {b.count.toLocaleString("th-TH")}{" "}
                      <span className="text-xs font-normal text-slate-500">เครื่อง</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <span>
                ค้างเฉลี่ย{" "}
                <strong className="text-slate-900">{formatDays(timing.avg_waiting_days)}</strong>
              </span>
              <span>
                มัธยฐาน{" "}
                <strong className="text-slate-900">{formatDays(timing.median_waiting_days)}</strong>
              </span>
              <span>
                ค้างนานสุด{" "}
                <strong className="text-rose-700">{formatDays(timing.max_waiting_days)}</strong>
              </span>
            </div>

            {/* Top Waiting Factories */}
            {topWaitingFactories.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-xs font-semibold text-slate-700">
                  โรงงานที่มีเคสค้างรอคืนมากสุด
                </div>
                <div className="space-y-2">
                  {topWaitingFactories.map((f) => {
                    const tot = Math.max(1, f.waiting_cases);
                    return (
                      <button
                        key={f.factory_id}
                        type="button"
                        onClick={() => jumpToAging("waiting", f.factory_id)}
                        className="w-full rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-left transition hover:border-slate-300 hover:bg-slate-50"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium text-slate-900">
                            {f.factory_name}
                          </span>
                          <span className="shrink-0 font-semibold text-amber-800">
                            {f.waiting_cases} เครื่อง · เฉลี่ย {formatDays(f.timing.avg_waiting_days)}
                          </span>
                        </div>
                        <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="bg-sky-500"
                            style={{ width: `${(f.timing.aging.d0_30 * 100) / tot}%` }}
                          />
                          <div
                            className="bg-amber-400"
                            style={{ width: `${(f.timing.aging.d31_60 * 100) / tot}%` }}
                          />
                          <div
                            className="bg-orange-500"
                            style={{ width: `${(f.timing.aging.d61_90 * 100) / tot}%` }}
                          />
                          <div
                            className="bg-rose-600"
                            style={{ width: `${(f.timing.aging.d90_plus * 100) / tot}%` }}
                          />
                        </div>
                        <div className="mt-1 flex gap-2 text-[10px] text-slate-500">
                          <span>≤30: {f.timing.aging.d0_30}</span>
                          <span>31–60: {f.timing.aging.d31_60}</span>
                          <span>61–90: {f.timing.aging.d61_90}</span>
                          <span className="font-semibold text-rose-700">
                            &gt;90: {f.timing.aging.d90_plus}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Row 2.5 (Phase 1 & 2): 3-Stage Timing, MoM Trends, Negotiation Performance & Data Readiness */}
        <section className="space-y-4">
          {/* 3-Stage Speed Funnel */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <TrendingUp className="h-4 w-4 text-blue-600" />
                  แยกความเร็ว 3 ช่วง — ดูว่าช้าที่ฝั่งเราหรือฝั่งโรงงาน
                </h2>
                <p className="text-[11px] text-slate-500">
                  แบ่งเวลาตั้งแต่เคสเข้าจนได้คืนออกเป็น 3 ขั้นตอน เพื่อวัดว่าทีมเราเตรียมส่งเร็วขึ้น และตามจนโรงงานตอบ/คืนเร็วขึ้นไหม
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                รวมทั้งเส้นทาง: เฉลี่ย {formatDays(timing.avg_days)} · มัธยฐาน{" "}
                {formatDays(timing.median_days)}
              </span>
            </div>

            <div className="mt-3.5 grid grid-cols-1 items-stretch gap-3 md:grid-cols-3">
              {[
                {
                  step: "ช่วง 1 · ฝั่งทีมเรา",
                  title: "งานเข้า → ส่งเคลมโรงงาน",
                  desc: "ความเร็วในการรวบรวมข้อมูลและส่งเคส",
                  stat: data.stage_timing.open_to_sent,
                  tone: "border-blue-200 bg-blue-50/40",
                  accent: "text-blue-700",
                },
                {
                  step: "ช่วง 2 · การสื่อสาร / ตามงาน",
                  title: "ส่งเคลม → โรงงานตอบ",
                  desc: "ความเร็วในการคุยและตามจนโรงงานตัดสินใจ",
                  stat: data.stage_timing.sent_to_responded,
                  tone: "border-amber-200 bg-amber-50/40",
                  accent: "text-amber-700",
                },
                {
                  step: "ช่วง 3 · ปิดจบรับคืน",
                  title: "โรงงานตอบ → บันทึกได้คืนจริง",
                  desc: "ความเร็วในการเก็บของ / หักยอดหลังตกลง",
                  stat: data.stage_timing.responded_to_recovered,
                  tone: "border-emerald-200 bg-emerald-50/40",
                  accent: "text-emerald-700",
                },
              ].map((s, idx) => (
                <div
                  key={s.step}
                  className={`relative rounded-xl border p-3.5 ${s.tone}`}
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>{s.step}</span>
                    <span className="rounded bg-white/80 px-1.5 py-0.5 text-[10px] text-slate-500">
                      {s.stat.sample} เคส
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-bold text-slate-900">{s.title}</div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className={`text-xl font-bold ${s.accent}`}>
                      {formatDays(s.stat.avg_days)}
                    </span>
                    <span className="text-[11px] text-slate-600">
                      (มัธยฐาน {formatDays(s.stat.median_days)})
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{s.desc}</p>
                  {idx < 2 && (
                    <ArrowRight className="pointer-events-none absolute -right-3 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-slate-300 md:block" />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* MoM Trend Charts (Phase 1) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left: Monthly Flow & Backlog >90d Burn-down */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    เทรนด์รายเดือน: งานเข้า vs ได้คืน &amp; ค้าง &gt;90 วัน
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    วัดว่าเราเร่งปิดเคสแซงงานเข้าใหม่ และลดยอดค้างสะสมเกิน 90 วันลงได้จริงไหม
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600">
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />
                    เข้าใหม่
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                    ได้คืน
                  </span>
                  <span className="flex items-center gap-1 text-rose-700">
                    <span className="h-0.5 w-3 bg-rose-600" />
                    ค้าง &gt;90 วัน
                  </span>
                </div>
              </div>
              <div className="mt-3">
                <MonthlyFlowAndBacklogChart trends={data.monthly_trends} />
              </div>
            </div>

            {/* Right: Monthly Quality (Value Recovery % & High-Value Mix) vs Speed */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    เทรนด์คุณภาพการเคลมรายเดือน (MoM)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {trendMode === "value"
                      ? "เส้นน้ำเงิน = % มูลค่าได้คืนเทียบต้นทุนของเคสที่ปิด · แท่งม่วง = สัดส่วนของมูลค่าสูง (เครื่อง/หักยอด/คืนเงิน)"
                      : "เส้นเข้ม = มัธยฐาน (วัน) · แท่งอ่อน = ค่าเฉลี่ย (วัน) ของเคสที่ปิดได้ในแต่ละเดือน"}
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTrendMode("value")}
                    className={`rounded-md px-2.5 py-1 font-semibold transition ${
                      trendMode === "value"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    คุ้มค่า (% มูลค่า)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrendMode("speed")}
                    className={`rounded-md px-2.5 py-1 font-semibold transition ${
                      trendMode === "speed"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    ความเร็ว (วัน)
                  </button>
                </div>
              </div>
              <div className="mt-3">
                <MonthlyQualityTrendChart trends={data.monthly_trends} mode={trendMode} />
              </div>
            </div>
          </div>

          {/* Phase 2: Negotiation Effectiveness + Data Readiness & Rejection Reasons */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left: Negotiation & Communication Performance */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <MessageSquare className="h-4 w-4 text-teal-600" />
                    วัดผล “การคุยและต่อรอง” กับโรงงาน (Negotiation &amp; Follow-up)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    เก็บประวัติทุกครั้งที่ตีกลับ/ต่อรอง และบันทึกการตามงานจากแท็บ &ldquo;ไทม์ไลน์รายเคส&rdquo; ด้านล่าง
                  </p>
                </div>
                <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-medium text-teal-700">
                  เก็บประวัติแล้ว {data.negotiation.tracked_cases} เคส
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                  <div className="text-[11px] font-medium text-emerald-800">
                    มูลค่าที่ได้เพิ่ม (Uplift)
                  </div>
                  <div className="mt-1 text-lg font-bold text-emerald-700">
                    {formatBaht(data.negotiation.negotiation_uplift_amount)}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    อัปเกรดประเภท {data.negotiation.upgraded_comp_cases} เคส
                  </div>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                  <div className="text-[11px] font-medium text-blue-800">
                    พลิกเคสปฏิเสธ (Overturn)
                  </div>
                  <div className="mt-1 text-lg font-bold text-blue-700">
                    {data.negotiation.overturn_rate_pct != null
                      ? `${data.negotiation.overturn_rate_pct.toFixed(1)}%`
                      : "—"}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    พลิกได้ {data.negotiation.overturned_cases} /{" "}
                    {data.negotiation.ever_rejected_cases} เคส
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <div className="text-[11px] font-medium text-slate-700">
                    ผ่านรอบแรก (First-Pass)
                  </div>
                  <div className="mt-1 text-lg font-bold text-slate-900">
                    {data.negotiation.first_pass_rate_pct != null
                      ? `${data.negotiation.first_pass_rate_pct.toFixed(1)}%`
                      : "—"}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    ตีกลับ {data.negotiation.returned_cases} เคส · เฉลี่ย{" "}
                    {data.negotiation.avg_rounds ?? "—"} รอบ
                  </div>
                </div>

                <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3">
                  <div className="text-[11px] font-medium text-teal-800">
                    บันทึกการตามงาน
                  </div>
                  <div className="mt-1 text-lg font-bold text-teal-700">
                    {data.negotiation.follow_up_total.toLocaleString("th-TH")}{" "}
                    <span className="text-xs font-medium">ครั้ง</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    ครอบคลุม {data.negotiation.followed_up_cases} เครื่อง
                  </div>
                </div>
              </div>

              {/* Rejection Reason Breakdown */}
              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>หมวดเหตุผลที่โรงงานปฏิเสธ (เอาไว้แก้จุดอ่อนตอนคุย)</span>
                  {data.negotiation.avg_days_with_followup != null && (
                    <span className="text-[11px] font-normal text-teal-700">
                      เคสที่บันทึกตาม: เฉลี่ย{" "}
                      <strong>{formatDays(data.negotiation.avg_days_with_followup)}</strong> vs
                      ไม่ตาม:{" "}
                      <strong>{formatDays(data.negotiation.avg_days_without_followup)}</strong>
                    </span>
                  )}
                </div>
                {data.negotiation.rejection_reasons.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    ยังไม่มีเคสที่ถูกโรงงานปฏิเสธในช่วงเวลานี้
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {data.negotiation.rejection_reasons.map((item) => {
                      const pct =
                        data.negotiation.ever_rejected_cases > 0
                          ? (item.count * 100) / data.negotiation.ever_rejected_cases
                          : 0;
                      return (
                        <div key={item.tag} className="text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-800">{item.label}</span>
                            <span className="text-slate-600">
                              <strong className="text-rose-700">{item.count} เคส</strong>
                              {item.overturned > 0 && (
                                <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  พลิกได้ {item.overturned}
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-rose-400"
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Data Readiness Leading Indicator */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <ShieldCheck className="h-4 w-4 text-blue-600" />
                    ความพร้อมข้อมูลต้นทาง vs อัตราได้คืน
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    เทียบเคสที่ข้อมูลครบ (Serial + จับคู่ PO + รายละเอียดอาการ) กับเคสที่ข้อมูลขาด
                  </p>
                </div>
              </div>

              <div className="mt-3.5 space-y-3">
                {data.data_readiness.map((b) => {
                  const isGood = b.key === "complete";
                  return (
                    <div
                      key={b.key}
                      className={`rounded-xl border p-3.5 ${
                        isGood
                          ? "border-emerald-200 bg-emerald-50/40"
                          : "border-amber-200 bg-amber-50/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{b.label}</span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {b.cases.toLocaleString("th-TH")} เครื่อง
                        </span>
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <div className="text-[10px] text-slate-500">อัตราได้คืน</div>
                          <div
                            className={`text-base font-bold ${
                              isGood ? "text-emerald-700" : "text-amber-700"
                            }`}
                          >
                            {b.recovery_pct.toFixed(1)}%
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">ได้คืน / ปฏิเสธ</div>
                          <div className="font-semibold text-slate-800">
                            {b.recovered_cases} /{" "}
                            <span className="text-rose-600">{b.rejected_cases}</span>
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">เวลาเฉลี่ย</div>
                          <div className="font-semibold text-teal-700">
                            {formatDays(b.avg_days)}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/80">
                        <div
                          className={`h-full rounded-full ${
                            isGood ? "bg-emerald-500" : "bg-amber-500"
                          }`}
                          style={{ width: `${Math.min(100, b.recovery_pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <strong>ทิป:</strong> กดปุ่ม{" "}
                <span className="font-semibold text-teal-700">&ldquo;คุย / ตามงาน&rdquo;</span>{" "}
                ในแท็บไทม์ไลน์รายเคส เพื่อบันทึกทุกครั้งที่ทัก WeChat/Email หรือตั้งเป้าสิ่งที่ขอ
                ระบบจะคำนวณ <strong>Uplift</strong> และ <strong>Overturn Rate</strong> ให้ทันที
              </div>
            </div>
          </div>
        </section>

        {/* Row 3: "ได้คืนเป็นอะไรบ้าง" + Top 10 Factory Stacked Bar */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Breakdown of what we received back */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  ที่ได้คืนมา เป็นอะไรบ้าง?
                </h2>
                <p className="text-[11px] text-slate-500">
                  คลิกที่ประเภทเพื่อกรองดูเฉพาะโรงงานและรายการประเภทนั้น
                </p>
              </div>
              {selectedType !== "all" && (
                <button
                  type="button"
                  onClick={() => setSelectedType("all")}
                  className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                >
                  แสดงทั้งหมด
                </button>
              )}
            </div>

            <div className="mt-3 grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <CompTypeDonutChart
                  items={data.by_type}
                  totalAmount={totals.recovered_amount}
                />
              </div>

              <div className="space-y-2 sm:col-span-7">
                {data.by_type.map((item) => {
                  const meta = COMP_TYPE_META[item.comp_type];
                  const active = selectedType === item.comp_type;
                  return (
                    <button
                      key={item.comp_type}
                      type="button"
                      onClick={() =>
                        setSelectedType(active ? "all" : item.comp_type)
                      }
                      className={`w-full rounded-lg border p-2.5 text-left transition ${
                        active
                          ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                          : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                          {meta.label}
                        </span>
                        <span className="text-xs font-bold text-slate-900">
                          {formatBaht(item.amount)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {item.task_count.toLocaleString("th-TH")} เคส ·{" "}
                          {item.batch_count.toLocaleString("th-TH")} รายการ
                        </span>
                        <span className="font-semibold text-slate-700">
                          {formatPct(item.share_pct)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Stacked Bar Chart by Factory */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  ยอดที่ได้คืนแยกรายโรงงาน (Top 10)
                </h2>
                <p className="text-[11px] text-slate-500">
                  แยกสีตามประเภทการชดเชยที่โรงงานคืนให้จริง
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                {COMP_TYPE_ORDER.map((ct) => (
                  <span key={ct} className="flex items-center gap-1">
                    <span
                      className="h-2.5 w-2.5 rounded-sm"
                      style={{ backgroundColor: COMP_TYPE_META[ct].color }}
                    />
                    {COMP_TYPE_META[ct].short}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-3">
              <FactoryCompStackedChart factories={data.factories} />
            </div>
          </div>
        </section>

        {/* Row 4: Toolbar + 3 Detailed Views */}
        <section
          id="recovery-detail-section"
          className="scroll-mt-16 rounded-xl border border-slate-200 bg-white shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("weekly")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
                  viewMode === "weekly"
                    ? "bg-white text-blue-700 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                เทียบรายสัปดาห์ (WoW)
              </button>
              <button
                type="button"
                onClick={() => setViewMode("factories")}
                className={`rounded-md px-3 py-1.5 font-semibold transition ${
                  viewMode === "factories"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                แยกรายโรงงาน ({filteredFactories.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode("timeline")}
                className={`rounded-md px-3 py-1.5 font-semibold transition ${
                  viewMode === "timeline"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                ไทม์ไลน์รายเคส ({filteredTimeline.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode("batches")}
                className={`rounded-md px-3 py-1.5 font-semibold transition ${
                  viewMode === "batches"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                ประวัติรายการที่ได้คืน ({allBatches.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ค้นหาโรงงาน / รุ่น / SKU / เลขเคส..."
                  className="w-60 rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
                />
              </div>

              {viewMode === "factories" && (
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    className="bg-transparent font-medium text-slate-800 focus:outline-none"
                  >
                    <option value="recovered_amount">เรียง: ยอดได้คืนมากสุด</option>
                    <option value="fastest_avg">เรียง: ได้คืนเร็วสุด (วันเฉลี่ย)</option>
                    <option value="longest_waiting">เรียง: ค้างนานสุด (วันเฉลี่ย)</option>
                    <option value="requested_cases">เรียง: ส่งเคลมมากสุด</option>
                    <option value="recovery_case_pct">เรียง: % ได้คืนมากสุด</option>
                    <option value="waiting_cases">เรียง: รอคืนมากสุด</option>
                  </select>
                </label>
              )}

              {viewMode === "timeline" && (
                <>
                  <select
                    value={timelineFactory}
                    onChange={(e) => {
                      setTimelineFactory(e.target.value);
                      setTimelineLimit(60);
                    }}
                    className="max-w-[200px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-slate-400 focus:outline-none"
                  >
                    <option value="all">ทุกโรงงาน ({data.factories.length})</option>
                    {data.factories.map((f) => (
                      <option key={f.factory_id} value={f.factory_id}>
                        {f.factory_name} ({f.requested_cases})
                      </option>
                    ))}
                  </select>

                  <select
                    value={timelineSort}
                    onChange={(e) => setTimelineSort(e.target.value as TimelineSort)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-slate-400 focus:outline-none"
                  >
                    <option value="opened_desc">เรียง: งานเข้าล่าสุด</option>
                    <option value="recovered_desc">เรียง: ได้คืนล่าสุด</option>
                    <option value="duration_desc">เรียง: ใช้เวลานานสุด</option>
                    <option value="duration_asc">เรียง: ได้คืนเร็วสุด</option>
                    <option value="waiting_desc">เรียง: ค้างรอคืนนานสุด</option>
                  </select>
                </>
              )}
            </div>
          </div>

          {/* View 0: Weekly Comparison (WoW) */}
          {viewMode === "weekly" && (
            <WeeklyComparisonPanel
              weeks={data.weekly_trends}
              timeline={data.timeline}
              searchQuery={query}
              onOpenCase={(row) => setActiveCaseRow(row)}
            />
          )}

          {/* View 1: Per-Factory Expandable Cards */}
          {viewMode === "factories" && (
            <div className="divide-y divide-slate-200">
              {filteredFactories.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-400">
                  ไม่พบข้อมูลโรงงานที่ตรงกับตัวกรอง
                </div>
              ) : (
                filteredFactories.map((factory) => (
                  <FactoryAccordionRow
                    key={factory.factory_id}
                    factory={factory}
                    factoryTimeline={timelineByFactory.get(factory.factory_id) ?? []}
                    expanded={expandedFactory === factory.factory_id}
                    onToggle={() =>
                      setExpandedFactory(
                        expandedFactory === factory.factory_id
                          ? null
                          : factory.factory_id
                      )
                    }
                    activeSubTab={factorySubTab[factory.factory_id] ?? "models"}
                    onChangeSubTab={(tab) =>
                      setFactorySubTab((prev) => ({
                        ...prev,
                        [factory.factory_id]: tab,
                      }))
                    }
                    onOpenCase={(row) => setActiveCaseRow(row)}
                  />
                ))
              )}
            </div>
          )}

          {/* View 2: Case-level Timeline */}
          {viewMode === "timeline" && (
            <div>
              <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 text-[11px]">
                {(
                  [
                    { key: "all" as const, label: "ทั้งหมด" },
                    { key: "recovered" as const, label: "ได้คืนแล้ว" },
                    { key: "waiting" as const, label: "ยังรอคืนทั้งหมด" },
                    { key: "d0_30" as const, label: "รอ ≤30 วัน" },
                    { key: "d31_60" as const, label: "รอ 31–60 วัน" },
                    { key: "d61_90" as const, label: "รอ 61–90 วัน" },
                    { key: "d90_plus" as const, label: "รอ >90 วัน" },
                    { key: "rejected" as const, label: "ปฏิเสธ" },
                  ]
                ).map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => {
                      setTimelineFilter(pill.key);
                      setTimelineLimit(60);
                    }}
                    className={`rounded-full border px-2.5 py-1 font-medium transition ${
                      timelineFilter === pill.key
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <TimelineTable
                rows={filteredTimeline.slice(0, timelineLimit)}
                showFactory={true}
                onOpenCase={(row) => setActiveCaseRow(row)}
              />

              {filteredTimeline.length > timelineLimit && (
                <div className="flex items-center justify-center gap-3 border-t border-slate-100 p-3 text-xs">
                  <span className="text-slate-500">
                    แสดง {timelineLimit.toLocaleString("th-TH")} จาก{" "}
                    {filteredTimeline.length.toLocaleString("th-TH")} เครื่อง
                  </span>
                  <button
                    type="button"
                    onClick={() => setTimelineLimit((n) => n + 100)}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    โหลดเพิ่ม +100
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimelineLimit(filteredTimeline.length)}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    แสดงทั้งหมด
                  </button>
                </div>
              )}
            </div>
          )}

          {/* View 3: Flat Compensation Batches History */}
          {viewMode === "batches" && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">วันที่บันทึก</th>
                    <th className="px-4 py-2.5">โรงงาน</th>
                    <th className="px-4 py-2.5">รุ่น / SKU</th>
                    <th className="px-4 py-2.5">ได้คืนเป็น</th>
                    <th className="px-4 py-2.5 text-right">จำนวนเคส</th>
                    <th className="px-4 py-2.5 text-right">ยอดชดเชย</th>
                    <th className="px-4 py-2.5">หมายเหตุ / เลขเคส</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allBatches.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-400">
                        ไม่พบประวัติรายการที่ได้คืน
                      </td>
                    </tr>
                  ) : (
                    allBatches.map((b) => {
                      const meta = COMP_TYPE_META[b.comp_type];
                      return (
                        <tr key={`${b.id}-${b.factory_id}`} className="hover:bg-slate-50/70">
                          <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                            {b.created_at.slice(0, 10)}
                          </td>
                          <td className="max-w-[210px] truncate px-4 py-2.5 font-medium text-slate-900">
                            {b.factory_name}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-800">{b.sku}</div>
                            {b.product_name !== b.sku && (
                              <div className="max-w-[180px] truncate text-[11px] text-slate-500">
                                {b.product_name}
                              </div>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badge}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium text-slate-800">
                            {b.task_count}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-bold text-emerald-700">
                            {formatBaht(b.amount)}
                          </td>
                          <td className="max-w-[260px] px-4 py-2.5 text-[11px] text-slate-600">
                            {b.note && (
                              <div className="font-medium text-slate-800">{b.note}</div>
                            )}
                            {b.task_numbers.length > 0 && (
                              <div className="truncate text-slate-400">
                                {b.task_numbers.slice(0, 4).join(", ")}
                                {b.task_numbers.length > 4
                                  ? ` +${b.task_numbers.length - 4}`
                                  : ""}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {activeCaseRow && (
        <CaseNegotiationModal
          row={activeCaseRow}
          onClose={() => setActiveCaseRow(null)}
          onUpdated={() => void refreshCurrentRange()}
        />
      )}
    </div>
  );
}

function TimelineTable({
  rows,
  showFactory,
  onOpenCase,
}: {
  rows: RecoveryCaseTimelineRow[];
  showFactory: boolean;
  onOpenCase: (row: RecoveryCaseTimelineRow) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[920px] text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
          <tr>
            <th className="px-3.5 py-2.5">เลขเคส</th>
            {showFactory && <th className="px-3.5 py-2.5">โรงงาน</th>}
            <th className="px-3.5 py-2.5">รุ่น / SKU</th>
            <th className="px-3.5 py-2.5">วันงานเข้า</th>
            <th className="px-3.5 py-2.5">ส่งเคลม / โรงงานตอบ</th>
            <th className="px-3.5 py-2.5">วันได้คืน</th>
            <th className="px-3.5 py-2.5 text-right">ใช้เวลา / ค้าง</th>
            <th className="px-3.5 py-2.5">ที่ได้คืน / ยอด</th>
            <th className="px-3.5 py-2.5 text-right">การคุย / ตามงาน</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={showFactory ? 9 : 8} className="p-8 text-center text-slate-400">
                ไม่พบรายการเคสที่ตรงกับตัวกรอง
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.task_id} className="hover:bg-slate-50/70">
                <td className="whitespace-nowrap px-3.5 py-2">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono font-semibold text-slate-900">
                    <span>{r.task_number || r.task_id.slice(0, 10)}</span>
                    {r.repeat_count > 1 && (
                      <span
                        title={`เคสเดิมของเครื่องนี้: ${r.related_task_numbers.join(", ")}`}
                        className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-800"
                      >
                        ซ้ำ {r.repeat_count}×
                      </span>
                    )}
                    {r.was_overturned && (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-blue-800">
                        พลิกอนุมัติ
                      </span>
                    )}
                    {r.round_count > 1 && (
                      <span className="rounded bg-violet-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-violet-800">
                        {r.round_count} รอบ
                      </span>
                    )}
                  </div>
                  {r.handled_by && (
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      ผู้ดูแล: {r.handled_by}
                    </div>
                  )}
                </td>
                {showFactory && (
                  <td className="max-w-[190px] truncate px-3.5 py-2 font-medium text-slate-800">
                    {r.factory_name}
                  </td>
                )}
                <td className="px-3.5 py-2">
                  <div className="font-semibold text-slate-900">{r.sku}</div>
                  {r.product_name !== r.sku && (
                    <div className="max-w-[160px] truncate text-[11px] text-slate-500">
                      {r.product_name}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3.5 py-2 font-medium text-slate-700">
                  {r.opened_on ?? "—"}
                </td>
                <td className="whitespace-nowrap px-3.5 py-2 text-[11px] text-slate-600">
                  {r.sent_on || r.responded_on ? (
                    <div className="space-y-0.5">
                      {r.sent_on && <div>ส่ง: {r.sent_on}</div>}
                      {r.responded_on && (
                        <div className="text-teal-700">ตอบ: {r.responded_on}</div>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3.5 py-2">
                  {r.status === "recovered" ? (
                    <span className="font-semibold text-emerald-700">
                      {r.recovered_on ?? "บันทึกแล้ว"}
                    </span>
                  ) : r.status === "rejected" ? (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                      โรงงานปฏิเสธ
                    </span>
                  ) : r.status === "proposed" ? (
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                      เสนอแล้ว รอยืนยัน
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      ยังรอคืน
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3.5 py-2 text-right">
                  {r.status === "recovered" ? (
                    <div>
                      <div className="font-bold text-teal-700">
                        {formatDays(r.days_to_recover)}
                      </div>
                      {r.days_from_responded != null && (
                        <div className="text-[10px] text-slate-400">
                          หลังตอบ {r.days_from_responded} วัน
                        </div>
                      )}
                      {r.days_from_sent != null && r.days_from_responded == null && (
                        <div className="text-[10px] text-slate-400">
                          หลังส่ง {r.days_from_sent} วัน
                        </div>
                      )}
                    </div>
                  ) : r.status === "waiting" || r.status === "proposed" ? (
                    <div>
                      <div
                        className={`font-bold ${
                          (r.days_waiting ?? 0) > 90
                            ? "text-rose-700"
                            : (r.days_waiting ?? 0) > 60
                              ? "text-orange-700"
                              : (r.days_waiting ?? 0) > 30
                                ? "text-amber-700"
                                : "text-sky-700"
                        }`}
                      >
                        ค้าง {formatDays(r.days_waiting)}
                      </div>
                      {r.days_from_sent != null && (
                        <div className="text-[10px] text-slate-400">
                          หลังส่ง {r.days_from_sent} วัน
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-3.5 py-2">
                  {r.status === "recovered" ? (
                    <div className="flex flex-wrap items-center gap-1">
                      {r.comp_types.map((ct) => (
                        <span
                          key={ct}
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${COMP_TYPE_META[ct].badge}`}
                        >
                          {COMP_TYPE_META[ct].short}
                        </span>
                      ))}
                      {r.recovered_amount > 0 && (
                        <span className="font-bold text-emerald-700">
                          {formatBaht(r.recovered_amount)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      ต้นทุน {formatBaht(r.unit_cost)}
                      {r.requested_amount != null && (
                        <span className="block text-[10px] text-blue-600">
                          เป้าขอ {formatBaht(r.requested_amount)}
                        </span>
                      )}
                    </span>
                  )}
                  {r.uplift_amount != null && r.uplift_amount > 0 && (
                    <div className="mt-0.5 text-[10px] font-semibold text-emerald-700">
                      ต่อรองเพิ่ม +{formatBaht(r.uplift_amount)}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3.5 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => onOpenCase(r)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                      r.follow_up_count > 0 || r.was_returned
                        ? "border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>
                      {r.follow_up_count > 0
                        ? `ตาม ${r.follow_up_count}×`
                        : "คุย / ตามงาน"}
                    </span>
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function FactoryAccordionRow({
  factory,
  factoryTimeline,
  expanded,
  onToggle,
  activeSubTab,
  onChangeSubTab,
  onOpenCase,
}: {
  factory: FactoryRecoveryRow;
  factoryTimeline: RecoveryCaseTimelineRow[];
  expanded: boolean;
  onToggle: () => void;
  activeSubTab: "models" | "timeline" | "batches";
  onChangeSubTab: (tab: "models" | "timeline" | "batches") => void;
  onOpenCase: (row: RecoveryCaseTimelineRow) => void;
}) {
  const activeTypes = COMP_TYPE_ORDER.filter(
    (ct) => factory.by_type[ct].amount > 0 || factory.by_type[ct].cases > 0
  );
  const { timing } = factory;

  return (
    <div className="bg-white">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full flex-col gap-3 px-4 py-4 text-left transition hover:bg-slate-50/70 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex min-w-0 items-start gap-2.5 lg:w-[34%]">
          <span className="mt-0.5 text-slate-400">
            {expanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-slate-900">
              {factory.factory_name}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                ขอเคลม {factory.requested_cases.toLocaleString("th-TH")} เครื่อง (
                {formatBaht(factory.requested_value)})
              </span>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">
                ได้คืน {factory.recovered_cases}
              </span>
              {factory.waiting_cases > 0 && (
                <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                  รอคืน {factory.waiting_cases}
                </span>
              )}
              {factory.rejected_cases > 0 && (
                <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">
                  ปฏิเสธ {factory.rejected_cases}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Recovery % + Speed + Amount */}
        <div className="grid grid-cols-3 gap-3 pl-6 lg:w-[36%] lg:pl-0">
          <div>
            <div className="text-[11px] text-slate-500">ได้คืน (เครื่อง)</div>
            <div className={`text-sm font-bold ${recoveryColor(factory.recovery_case_pct)}`}>
              {formatPct(factory.recovery_case_pct)}
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${recoveryBarColor(factory.recovery_case_pct)}`}
                style={{ width: `${Math.min(100, factory.recovery_case_pct)}%` }}
              />
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">ความเร็ว (เฉลี่ย)</div>
            <div className="text-sm font-bold text-teal-700">
              {formatDays(timing.avg_days)}
            </div>
            <div className="text-[10px] text-slate-500">
              {timing.median_days != null
                ? `มัธยฐาน ${formatDays(timing.median_days)}`
                : timing.avg_waiting_days != null
                  ? `ค้างเฉลี่ย ${formatDays(timing.avg_waiting_days)}`
                  : "—"}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">ยอดได้คืนจริง</div>
            <div className="text-sm font-bold text-emerald-700">
              {formatBaht(factory.recovered_amount)}
            </div>
            <div className="text-[10px] text-slate-500">
              {formatPct(factory.recovery_value_pct)} ของมูลค่าเคลม
            </div>
          </div>
        </div>

        {/* What we received back badges */}
        <div className="flex flex-wrap items-center gap-1.5 pl-6 lg:w-[28%] lg:justify-end lg:pl-0">
          {activeTypes.length === 0 ? (
            <span className="text-xs text-slate-400">ยังไม่ได้รับการชดเชย</span>
          ) : (
            activeTypes.map((ct) => {
              const meta = COMP_TYPE_META[ct];
              const stat = factory.by_type[ct];
              return (
                <span
                  key={ct}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badge}`}
                >
                  <span>{meta.short}</span>
                  <span className="font-bold">
                    {stat.amount > 0 ? formatBaht(stat.amount) : `${stat.cases} เคส`}
                  </span>
                </span>
              );
            })
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-4 sm:px-6">
          {/* Per-factory timing summary bar */}
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
            <span className="font-semibold text-slate-800">สถิติเวลาของโรงงานนี้:</span>
            <span>
              ได้คืนเฉลี่ย <strong className="text-teal-700">{formatDays(timing.avg_days)}</strong>
            </span>
            <span>·</span>
            <span>
              มัธยฐาน <strong className="text-slate-900">{formatDays(timing.median_days)}</strong>
            </span>
            <span>·</span>
            <span>
              ช่วง{" "}
              <strong className="text-slate-900">
                {timing.min_days != null && timing.max_days != null
                  ? `${timing.min_days}–${timing.max_days} วัน`
                  : "—"}
              </strong>
            </span>
            {timing.waiting_sample > 0 && (
              <>
                <span>·</span>
                <span>
                  ยังค้างเฉลี่ย{" "}
                  <strong className="text-amber-700">{formatDays(timing.avg_waiting_days)}</strong>{" "}
                  (≤30: {timing.aging.d0_30} / 31–60: {timing.aging.d31_60} / 61–90:{" "}
                  {timing.aging.d61_90} / &gt;90:{" "}
                  <strong className="text-rose-700">{timing.aging.d90_plus}</strong>)
                </span>
              </>
            )}
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onChangeSubTab("models")}
                className={`rounded-md px-3 py-1 font-medium ${
                  activeSubTab === "models"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                แยกตามรุ่นสินค้า ({factory.models.length})
              </button>
              <button
                type="button"
                onClick={() => onChangeSubTab("timeline")}
                className={`rounded-md px-3 py-1 font-medium ${
                  activeSubTab === "timeline"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                ไทม์ไลน์เคส ({factoryTimeline.length})
              </button>
              <button
                type="button"
                onClick={() => onChangeSubTab("batches")}
                className={`rounded-md px-3 py-1 font-medium ${
                  activeSubTab === "batches"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                ประวัติที่ได้คืน ({factory.batches.length})
              </button>
            </div>
          </div>

          {activeSubTab === "models" && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">รุ่น / SKU</th>
                    <th className="px-3 py-2 text-right">ขอเคลม (เครื่อง)</th>
                    <th className="px-3 py-2 text-right">ได้คืน (เครื่อง)</th>
                    <th className="px-3 py-2 text-right">รอคืน</th>
                    <th className="px-3 py-2 text-right">% ได้คืน</th>
                    <th className="px-3 py-2 text-right">ยอดได้คืนจริง</th>
                    <th className="px-3 py-2">ได้คืนเป็นอะไรบ้าง</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {factory.models.map((m) => (
                    <tr key={m.sku} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900">{m.sku}</div>
                        {m.product_name !== m.sku && (
                          <div className="max-w-[220px] truncate text-[11px] text-slate-500">
                            {m.product_name}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-slate-800">
                        {m.requested_cases}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                        {m.recovered_cases}
                      </td>
                      <td className="px-3 py-2 text-right text-amber-700">
                        {m.waiting_cases}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-bold ${recoveryColor(
                          m.recovery_case_pct
                        )}`}
                      >
                        {formatPct(m.recovery_case_pct)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-700">
                        {formatBaht(m.recovered_amount)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {COMP_TYPE_ORDER.filter(
                            (ct) => m.by_type[ct].amount > 0 || m.by_type[ct].cases > 0
                          ).map((ct) => (
                            <span
                              key={ct}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${COMP_TYPE_META[ct].badge}`}
                            >
                              {COMP_TYPE_META[ct].short}{" "}
                              {m.by_type[ct].amount > 0
                                ? formatBaht(m.by_type[ct].amount)
                                : `${m.by_type[ct].cases} เคส`}
                            </span>
                          ))}
                          {COMP_TYPE_ORDER.every(
                            (ct) => m.by_type[ct].amount === 0 && m.by_type[ct].cases === 0
                          ) && <span className="text-[11px] text-slate-400">—</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeSubTab === "timeline" && (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <TimelineTable
                rows={factoryTimeline.slice(0, 100)}
                showFactory={false}
                onOpenCase={onOpenCase}
              />
              {factoryTimeline.length > 100 && (
                <div className="border-t border-slate-100 px-3 py-2 text-center text-[11px] text-slate-500">
                  แสดง 100 รายการล่าสุดของโรงงานนี้ (ดูครบทั้งหมด {factoryTimeline.length} เครื่องได้ที่แท็บ &ldquo;ไทม์ไลน์รายเคส&rdquo; ด้านบน)
                </div>
              )}
            </div>
          )}

          {activeSubTab === "batches" && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">วันที่</th>
                    <th className="px-3 py-2">รุ่น / SKU</th>
                    <th className="px-3 py-2">ประเภทที่ได้คืน</th>
                    <th className="px-3 py-2 text-right">เคส</th>
                    <th className="px-3 py-2 text-right">ยอดชดเชย</th>
                    <th className="px-3 py-2">หมายเหตุ / เลขเคส</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {factory.batches.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">
                        ยังไม่มีประวัติการบันทึกชดเชยจากโรงงานนี้
                      </td>
                    </tr>
                  ) : (
                    factory.batches.map((b) => {
                      const meta = COMP_TYPE_META[b.comp_type];
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                            {b.created_at.slice(0, 10)}
                          </td>
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            {b.sku}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.badge}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-medium text-slate-800">
                            {b.task_count}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-emerald-700">
                            {formatBaht(b.amount)}
                          </td>
                          <td className="max-w-[260px] px-3 py-2 text-[11px] text-slate-600">
                            {b.note && (
                              <div className="font-medium text-slate-800">{b.note}</div>
                            )}
                            {b.task_numbers.length > 0 && (
                              <div className="truncate text-slate-400">
                                {b.task_numbers.slice(0, 5).join(", ")}
                                {b.task_numbers.length > 5
                                  ? ` +${b.task_numbers.length - 5}`
                                  : ""}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
