"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  PackageCheck,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import type { CompType } from "@/types/dashboard";
import {
  COMP_TYPE_META,
  COMP_TYPE_ORDER,
  type FactoryRecoveryResponse,
  type FactoryRecoveryRow,
  type RecoveryRange,
} from "@/types/factoryRecovery";
import {
  CompTypeDonutChart,
  FactoryCompStackedChart,
} from "./FactoryRecoveryCharts";

function formatBaht(n: number): string {
  return `฿${Math.round(n).toLocaleString("th-TH")}`;
}

function formatPct(n: number): string {
  return `${n.toFixed(1)}%`;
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

type SortKey = "recovered_amount" | "requested_cases" | "recovery_case_pct" | "waiting_cases";

export function FactoryRecoveryClient({
  initialData,
}: {
  initialData: FactoryRecoveryResponse;
}) {
  const [data, setData] = useState<FactoryRecoveryResponse>(initialData);
  const [range, setRange] = useState<RecoveryRange>(initialData.range);
  const [loading, setLoading] = useState(false);
  const [viewMode, setViewMode] = useState<"factories" | "batches">("factories");
  const [selectedType, setSelectedType] = useState<CompType | "all">("all");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("recovered_amount");
  const [expandedFactory, setExpandedFactory] = useState<string | null>(
    initialData.factories[0]?.factory_id ?? null
  );
  const [factorySubTab, setFactorySubTab] = useState<Record<string, "models" | "batches">>({});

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

  const filteredFactories = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.factories.filter((f) => {
      if (selectedType !== "all" && f.by_type[selectedType].amount <= 0 && f.by_type[selectedType].cases <= 0) {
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
      return b.recovered_amount - a.recovered_amount || b.requested_cases - a.requested_cases;
    });
  }, [data.factories, query, selectedType, sortBy]);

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

  const { totals } = data;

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
                สรุปยอดขอเคลมโรงงาน &amp; สิ่งที่ได้คืน
              </h1>
              <p className="text-[11px] text-slate-500">
                ติดตามเคสที่ส่งเคลมโรงงาน อัตราได้คืน (%) และรายละเอียดประเภทการชดเชยที่ได้รับจริง
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              ไปขอเคลมจากโรงงานแล้วทั้งหมด
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900">
                {totals.requested_cases.toLocaleString("th-TH")}
              </span>
              <span className="text-xs font-medium text-slate-500">เคส</span>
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
                รอตอบ {totals.waiting_cases.toLocaleString("th-TH")}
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
                {totals.recovered_cases.toLocaleString("th-TH")} เคส
              </span>{" "}
              · บันทึกแล้ว {totals.batch_count.toLocaleString("th-TH")} รายการ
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
                <span className="ml-1.5 text-xs text-slate-500">ตามจำนวนเคส</span>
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

          {/* Card 4: What we got back (quick visual stack) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">
              สัดส่วนสิ่งที่ได้คืน (4 ประเภท)
            </div>
            <div className="mt-2.5 flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
              {data.by_type.map((item) =>
                item.share_pct > 0 ? (
                  <div
                    key={item.comp_type}
                    title={`${COMP_TYPE_META[item.comp_type].label}: ${formatBaht(item.amount)} (${formatPct(item.share_pct)})`}
                    className={COMP_TYPE_META[item.comp_type].bar}
                    style={{ width: `${item.share_pct}%` }}
                  />
                ) : null
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px]">
              {data.by_type.map((item) => (
                <div key={item.comp_type} className="flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1.5 truncate text-slate-600">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: COMP_TYPE_META[item.comp_type].color }}
                    />
                    {COMP_TYPE_META[item.comp_type].short}
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatPct(item.share_pct)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Row 2: "ได้คืนเป็นอะไรบ้าง" + Top 10 Factory Stacked Bar */}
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

        {/* Row 3: Toolbar + Detailed Breakdown */}
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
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
                    <option value="requested_cases">เรียง: ส่งเคลมมากสุด</option>
                    <option value="recovery_case_pct">เรียง: % ได้คืนมากสุด</option>
                    <option value="waiting_cases">เรียง: รอตอบมากสุด</option>
                  </select>
                </label>
              )}
            </div>
          </div>

          {/* View 1: Per-Factory Expandable Cards */}
          {viewMode === "factories" ? (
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
                  />
                ))
              )}
            </div>
          ) : (
            /* View 2: Flat Compensation Batches History */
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
    </div>
  );
}

function FactoryAccordionRow({
  factory,
  expanded,
  onToggle,
  activeSubTab,
  onChangeSubTab,
}: {
  factory: FactoryRecoveryRow;
  expanded: boolean;
  onToggle: () => void;
  activeSubTab: "models" | "batches";
  onChangeSubTab: (tab: "models" | "batches") => void;
}) {
  const activeTypes = COMP_TYPE_ORDER.filter(
    (ct) => factory.by_type[ct].amount > 0 || factory.by_type[ct].cases > 0
  );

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
                ขอเคลม {factory.requested_cases.toLocaleString("th-TH")} เคส (
                {formatBaht(factory.requested_value)})
              </span>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">
                ได้คืน {factory.recovered_cases}
              </span>
              {factory.waiting_cases > 0 && (
                <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                  รอตอบ {factory.waiting_cases}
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

        {/* Recovery % + Progress */}
        <div className="grid grid-cols-2 gap-4 pl-6 lg:w-[28%] lg:pl-0">
          <div>
            <div className="text-[11px] text-slate-500">ได้คืน (ตามเคส)</div>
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
            <div className="text-[11px] text-slate-500">ยอดได้คืนจริง</div>
            <div className="text-sm font-bold text-emerald-700">
              {formatBaht(factory.recovered_amount)}
            </div>
            <div className="text-[11px] text-slate-500">
              {formatPct(factory.recovery_value_pct)} ของมูลค่าเคลม
            </div>
          </div>
        </div>

        {/* What we received back badges */}
        <div className="flex flex-wrap items-center gap-1.5 pl-6 lg:w-[36%] lg:justify-end lg:pl-0">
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

          {activeSubTab === "models" ? (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">รุ่น / SKU</th>
                    <th className="px-3 py-2 text-right">ขอเคลม (เคส)</th>
                    <th className="px-3 py-2 text-right">ได้คืน (เคส)</th>
                    <th className="px-3 py-2 text-right">รอตอบ</th>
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
                      <td className={`px-3 py-2 text-right font-bold ${recoveryColor(m.recovery_case_pct)}`}>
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
          ) : (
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
