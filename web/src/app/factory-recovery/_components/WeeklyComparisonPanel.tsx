"use client";

import { useMemo, useState } from "react";
import { CalendarDays, MessageSquare, TrendingDown, TrendingUp } from "lucide-react";
import {
  COMP_TYPE_META,
  COMP_TYPE_ORDER,
  type RecoveryCaseTimelineRow,
  type WeeklyRecoverySummary,
} from "@/types/factoryRecovery";
import { WeeklyComparisonChart } from "./FactoryRecoveryCharts";

function formatBaht(n: number): string {
  return `฿${Math.round(n).toLocaleString("th-TH")}`;
}

function formatDays(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return Number.isInteger(n) ? `${n} วัน` : `${n.toFixed(1)} วัน`;
}

const TH_MONTHS = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];

function formatWeekRangeLabel(weekStart: string, weekEnd: string): string {
  const [, m1, d1] = weekStart.split("-");
  const [, m2, d2] = weekEnd.split("-");
  const mn1 = TH_MONTHS[Number(m1) - 1] ?? m1;
  const mn2 = TH_MONTHS[Number(m2) - 1] ?? m2;
  if (m1 === m2) return `${Number(d1)}–${Number(d2)} ${mn1}`;
  return `${Number(d1)} ${mn1} – ${Number(d2)} ${mn2}`;
}

function DeltaBadge({
  diff,
  unit = "",
  positiveIsGood = true,
  isBaht = false,
}: {
  diff: number | null;
  unit?: string;
  positiveIsGood?: boolean;
  isBaht?: boolean;
}) {
  if (diff == null) return null;
  if (Math.abs(diff) < 0.05) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
        เท่าสัปดาห์ก่อน
      </span>
    );
  }
  const isUp = diff > 0;
  const good = positiveIsGood ? isUp : !isUp;
  const sign = isUp ? "+" : "-";
  const formatted = isBaht
    ? `${sign}${formatBaht(Math.abs(diff))}`
    : `${sign}${Math.round(Math.abs(diff)).toLocaleString("th-TH")}${unit}`;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        good ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
      }`}
    >
      {isUp ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {formatted} vs สัปดาห์ก่อน
    </span>
  );
}

export function WeeklyComparisonPanel({
  weeks,
  timeline,
  searchQuery,
  onOpenCase,
}: {
  weeks: WeeklyRecoverySummary[];
  timeline: RecoveryCaseTimelineRow[];
  searchQuery: string;
  onOpenCase: (row: RecoveryCaseTimelineRow) => void;
}) {
  const latestWeek = weeks[weeks.length - 1];
  const prevWeekDefault = weeks[weeks.length - 2];

  // Default to current week; if current week has zero activity so far (e.g. early Monday),
  // still keep current week selectable right next to last week, and default to current week
  // so user sees "สัปดาห์นี้" immediately as asked.
  const [selectedWeekStart, setSelectedWeekStart] = useState<string>(
    latestWeek?.week_start ?? ""
  );
  const [caseTab, setCaseTab] = useState<"opened" | "recovered" | "sent">("opened");
  const [factoryFilter, setFactoryFilter] = useState<string>("all");

  const selectedIndex = useMemo(() => {
    const idx = weeks.findIndex((w) => w.week_start === selectedWeekStart);
    return idx >= 0 ? idx : Math.max(0, weeks.length - 1);
  }, [weeks, selectedWeekStart]);

  const current = weeks[selectedIndex] ?? latestWeek;
  const previous = selectedIndex > 0 ? weeks[selectedIndex - 1] : null;
  const chartWeeks = weeks.slice(-12);
  const tableWeeks = [...weeks.slice(-12)].reverse();

  // Filter cases belonging to the selected week
  const weekCases = useMemo(() => {
    if (!current) {
      return { opened: [], recovered: [], sent: [] };
    }
    const ws = current.week_start;
    const we = current.week_end;
    const q = searchQuery.trim().toLowerCase();

    const matchesQuery = (r: RecoveryCaseTimelineRow) => {
      if (!q) return true;
      return (
        r.task_number.toLowerCase().includes(q) ||
        r.factory_name.toLowerCase().includes(q) ||
        r.sku.toLowerCase().includes(q) ||
        r.product_name.toLowerCase().includes(q)
      );
    };

    const opened = timeline
      .filter((r) => r.opened_on && r.opened_on >= ws && r.opened_on <= we && matchesQuery(r))
      .sort(
        (a, b) =>
          (b.opened_on ?? "").localeCompare(a.opened_on ?? "") ||
          b.task_number.localeCompare(a.task_number)
      );

    const recovered = timeline
      .filter(
        (r) =>
          r.status === "recovered" &&
          r.recovered_on &&
          r.recovered_on >= ws &&
          r.recovered_on <= we &&
          matchesQuery(r)
      )
      .sort(
        (a, b) =>
          b.recovered_amount - a.recovered_amount ||
          (b.recovered_on ?? "").localeCompare(a.recovered_on ?? "")
      );

    const sent = timeline
      .filter((r) => r.sent_on && r.sent_on >= ws && r.sent_on <= we && matchesQuery(r))
      .sort(
        (a, b) =>
          (b.sent_on ?? "").localeCompare(a.sent_on ?? "") ||
          b.task_number.localeCompare(a.task_number)
      );

    return { opened, recovered, sent };
  }, [current, timeline, searchQuery]);

  // Per-factory breakdown for the selected week
  const weekFactories = useMemo(() => {
    const map = new Map<
      string,
      {
        factory_id: string;
        factory_name: string;
        opened: number;
        recovered: number;
        recovered_amount: number;
        sent: number;
      }
    >();
    const ensure = (r: RecoveryCaseTimelineRow) => {
      let item = map.get(r.factory_id);
      if (!item) {
        item = {
          factory_id: r.factory_id,
          factory_name: r.factory_name,
          opened: 0,
          recovered: 0,
          recovered_amount: 0,
          sent: 0,
        };
        map.set(r.factory_id, item);
      }
      return item;
    };
    for (const r of weekCases.opened) ensure(r).opened += 1;
    for (const r of weekCases.recovered) {
      const f = ensure(r);
      f.recovered += 1;
      f.recovered_amount += r.recovered_amount;
    }
    for (const r of weekCases.sent) ensure(r).sent += 1;
    return [...map.values()].sort(
      (a, b) =>
        b.recovered_amount - a.recovered_amount ||
        b.opened - a.opened ||
        b.sent - a.sent
    );
  }, [weekCases]);

  const activeRows = useMemo(() => {
    const base =
      caseTab === "opened"
        ? weekCases.opened
        : caseTab === "recovered"
          ? weekCases.recovered
          : weekCases.sent;
    if (factoryFilter === "all") return base;
    return base.filter((r) => r.factory_id === factoryFilter);
  }, [weekCases, caseTab, factoryFilter]);

  if (!current) {
    return (
      <div className="p-8 text-center text-sm text-slate-400">
        ยังไม่มีข้อมูลรายสัปดาห์
      </div>
    );
  }

  const isLatest = current.week_start === latestWeek?.week_start;
  const isPrev = current.week_start === prevWeekDefault?.week_start;

  function selectWeek(ws: string) {
    setSelectedWeekStart(ws);
    setFactoryFilter("all");
  }

  return (
    <div className="space-y-5 p-4 sm:p-5">
      {/* Week Selector Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarDays className="h-4 w-4 text-blue-600" />
          <span className="text-xs font-bold text-slate-900">
            สัปดาห์ที่เลือก:{" "}
            <span className="text-blue-700">
              จ. {formatWeekRangeLabel(current.week_start, current.week_end)}
            </span>
          </span>
          <span className="text-[11px] text-slate-500">
            ({current.week_start} ถึง {current.week_end})
          </span>
          {isLatest && (
            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
              สัปดาห์นี้
            </span>
          )}
          {isPrev && (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
              สัปดาห์ที่แล้ว
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {latestWeek && (
            <button
              type="button"
              onClick={() => selectWeek(latestWeek.week_start)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                isLatest
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              สัปดาห์นี้
            </button>
          )}
          {prevWeekDefault && (
            <button
              type="button"
              onClick={() => selectWeek(prevWeekDefault.week_start)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                isPrev
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              }`}
            >
              สัปดาห์ที่แล้ว
            </button>
          )}
          <select
            value={current.week_start}
            onChange={(e) => selectWeek(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 outline-none focus:border-slate-400"
          >
            {[...weeks].reverse().map((w, idx) => (
              <option key={w.week_start} value={w.week_start}>
                {idx === 0
                  ? `สัปดาห์นี้ (${formatWeekRangeLabel(w.week_start, w.week_end)})`
                  : idx === 1
                    ? `สัปดาห์ที่แล้ว (${formatWeekRangeLabel(w.week_start, w.week_end)})`
                    : `${formatWeekRangeLabel(w.week_start, w.week_end)} (${w.week_start.slice(0, 4)})`}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4 WoW Comparison KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Opened this week */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-500">งานเข้าใหม่สัปดาห์นี้</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-slate-900">
              {current.opened_cases.toLocaleString("th-TH")}
            </span>
            <span className="text-xs text-slate-500">เครื่อง</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            ต้นทุนรวม <strong className="text-slate-700">{formatBaht(current.opened_value)}</strong>
          </div>
          <div className="mt-2">
            <DeltaBadge
              diff={previous ? current.opened_cases - previous.opened_cases : null}
              unit=" เครื่อง"
              positiveIsGood={false}
            />
          </div>
        </div>

        {/* Card 2: Recovered this week (Cases + Baht) */}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-4">
          <div className="text-[11px] font-medium text-emerald-800">
            เคลมได้คืนในสัปดาห์นี้
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-700">
              {formatBaht(current.recovered_amount)}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            ปิดได้{" "}
            <strong className="text-emerald-800">
              {current.recovered_cases.toLocaleString("th-TH")} เครื่อง
            </strong>
            {current.value_recovery_pct != null && (
              <span> · {current.value_recovery_pct.toFixed(1)}% ของต้นทุน</span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            <DeltaBadge
              diff={previous ? current.recovered_amount - previous.recovered_amount : null}
              isBaht={true}
              positiveIsGood={true}
            />
          </div>
        </div>

        {/* Card 3: Sent to factory this week */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/30 p-4">
          <div className="text-[11px] font-medium text-blue-800">
            บันทึกส่งเคลมสัปดาห์นี้
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-blue-700">
              {current.sent_cases.toLocaleString("th-TH")}
            </span>
            <span className="text-xs text-slate-500">เครื่อง</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            โรงงานปฏิเสธสัปดาห์นี้:{" "}
            <strong className="text-rose-600">{current.rejected_cases} เครื่อง</strong>
          </div>
          <div className="mt-2">
            <DeltaBadge
              diff={previous ? current.sent_cases - previous.sent_cases : null}
              unit=" เครื่อง"
              positiveIsGood={true}
            />
          </div>
        </div>

        {/* Card 4: Net flow + speed */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium text-slate-500">
            Net Flow สัปดาห์นี้ (ได้คืน − เข้าใหม่)
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-bold ${
                current.net_flow > 0
                  ? "text-emerald-700"
                  : current.net_flow < 0
                    ? "text-rose-700"
                    : "text-slate-700"
              }`}
            >
              {current.net_flow > 0 ? `+${current.net_flow}` : current.net_flow}
            </span>
            <span className="text-xs text-slate-500">เครื่อง</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            ความเร็วปิดเคส:{" "}
            <strong className="text-teal-700">
              {formatDays(current.median_days_to_recover)}
            </strong>{" "}
            <span className="text-slate-400">(มัธยฐาน)</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {COMP_TYPE_ORDER.filter((ct) => current.by_type[ct].cases > 0).map((ct) => (
              <span
                key={ct}
                className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${COMP_TYPE_META[ct].badge}`}
              >
                {COMP_TYPE_META[ct].short} {current.by_type[ct].cases}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Chart + 12-Week Comparison Table */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                กราฟเทียบรายสัปดาห์ (12 สัปดาห์ล่าสุด)
              </h3>
              <p className="text-[11px] text-slate-500">
                คลิกที่แท่งกราฟสัปดาห์ใดก็ได้เพื่อดูรายการงานของสัปดาห์นั้น
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600">
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />
                งานเข้า
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
                ได้คืน
              </span>
              <span className="flex items-center gap-1 text-blue-700">
                <span className="h-0.5 w-3 bg-blue-600" />
                ยอดได้คืน (฿)
              </span>
            </div>
          </div>
          <div className="mt-3">
            <WeeklyComparisonChart
              weeks={chartWeeks}
              selectedWeekStart={current.week_start}
              onSelectWeek={selectWeek}
            />
          </div>
        </div>

        {/* Clickable 12-week summary table */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-6">
          <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5 text-xs font-bold text-slate-800">
            ตารางเทียบย้อนหลัง 12 สัปดาห์ (คลิกแถวเพื่อดูรายเคส)
          </div>
          <div className="max-h-[268px] overflow-y-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2">สัปดาห์ (จ.–อา.)</th>
                  <th className="px-2.5 py-2 text-right">งานเข้า</th>
                  <th className="px-2.5 py-2 text-right">ส่งเคลม</th>
                  <th className="px-2.5 py-2 text-right">ได้คืน</th>
                  <th className="px-2.5 py-2 text-right">ยอดที่ได้คืน</th>
                  <th className="px-3 py-2 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tableWeeks.map((w, idx) => {
                  const active = w.week_start === current.week_start;
                  return (
                    <tr
                      key={w.week_start}
                      onClick={() => selectWeek(w.week_start)}
                      className={`cursor-pointer transition ${
                        active ? "bg-blue-50/80 font-semibold" : "hover:bg-slate-50"
                      }`}
                    >
                      <td className="whitespace-nowrap px-3 py-2 text-slate-900">
                        <span>{formatWeekRangeLabel(w.week_start, w.week_end)}</span>
                        {idx === 0 && (
                          <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-semibold text-blue-800">
                            สัปดาห์นี้
                          </span>
                        )}
                        {idx === 1 && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium text-slate-600">
                            ก่อนหน้า
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-right text-slate-700">
                        {w.opened_cases}
                      </td>
                      <td className="px-2.5 py-2 text-right text-blue-700">
                        {w.sent_cases}
                      </td>
                      <td className="px-2.5 py-2 text-right font-semibold text-emerald-700">
                        {w.recovered_cases}
                      </td>
                      <td className="px-2.5 py-2 text-right font-bold text-emerald-700">
                        {w.recovered_amount > 0 ? formatBaht(w.recovered_amount) : "—"}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold ${
                          w.net_flow > 0
                            ? "text-emerald-700"
                            : w.net_flow < 0
                              ? "text-rose-600"
                              : "text-slate-400"
                        }`}
                      >
                        {w.net_flow > 0 ? `+${w.net_flow}` : w.net_flow}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Selected Week Factory Summary Chips */}
      {weekFactories.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700">
              สรุปรายโรงงานในสัปดาห์ {formatWeekRangeLabel(current.week_start, current.week_end)} (คลิกเพื่อกรองรายเคส)
            </span>
            {factoryFilter !== "all" && (
              <button
                type="button"
                onClick={() => setFactoryFilter("all")}
                className="font-medium text-blue-700 hover:underline"
              >
                แสดงทุกโรงงาน
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {weekFactories.map((f) => {
              const active = factoryFilter === f.factory_id;
              return (
                <button
                  key={f.factory_id}
                  type="button"
                  onClick={() =>
                    setFactoryFilter(active ? "all" : f.factory_id)
                  }
                  className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition ${
                    active
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                >
                  <div className="max-w-[200px] truncate font-semibold">
                    {f.factory_name}
                  </div>
                  <div
                    className={`mt-0.5 flex items-center gap-2 text-[10px] ${
                      active ? "text-slate-200" : "text-slate-500"
                    }`}
                  >
                    <span>เข้า {f.opened}</span>
                    <span>ส่ง {f.sent}</span>
                    <span className={active ? "text-emerald-300" : "font-semibold text-emerald-700"}>
                      คืน {f.recovered}
                      {f.recovered_amount > 0 ? ` (${formatBaht(f.recovered_amount)})` : ""}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected Week Case Lists */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setCaseTab("opened")}
              className={`rounded-md px-3 py-1 font-semibold transition ${
                caseTab === "opened"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              งานเข้าในสัปดาห์นี้ ({weekCases.opened.length})
            </button>
            <button
              type="button"
              onClick={() => setCaseTab("recovered")}
              className={`rounded-md px-3 py-1 font-semibold transition ${
                caseTab === "recovered"
                  ? "bg-emerald-700 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              เคลมได้คืนในสัปดาห์นี้ ({weekCases.recovered.length} ·{" "}
              {formatBaht(
                weekCases.recovered.reduce((s, r) => s + r.recovered_amount, 0)
              )}
              )
            </button>
            <button
              type="button"
              onClick={() => setCaseTab("sent")}
              className={`rounded-md px-3 py-1 font-semibold transition ${
                caseTab === "sent"
                  ? "bg-blue-700 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              ส่งเคลมในสัปดาห์นี้ ({weekCases.sent.length})
            </button>
          </div>
          <span className="text-[11px] text-slate-500">
            แสดง {activeRows.length} เครื่อง
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">เลขเคส</th>
                <th className="px-3.5 py-2.5">โรงงาน</th>
                <th className="px-3.5 py-2.5">รุ่น / SKU</th>
                <th className="px-3.5 py-2.5">วันงานเข้า</th>
                <th className="px-3.5 py-2.5">ส่งเคลม / ตอบ</th>
                <th className="px-3.5 py-2.5">สถานะ / วันได้คืน</th>
                <th className="px-3.5 py-2.5 text-right">ใช้เวลา / ค้าง</th>
                <th className="px-3.5 py-2.5">ที่ได้คืน / ต้นทุน</th>
                <th className="px-3.5 py-2.5 text-right">การคุย / ตามงาน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
                    {caseTab === "opened"
                      ? "ยังไม่มีงานเข้าใหม่ในสัปดาห์นี้"
                      : caseTab === "recovered"
                        ? "ยังไม่มียอดเคลมที่ได้คืนในสัปดาห์นี้"
                        : "ยังไม่มีรายการบันทึกส่งเคลมในสัปดาห์นี้"}
                  </td>
                </tr>
              ) : (
                activeRows.map((r) => (
                  <tr key={r.task_id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-3.5 py-2">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono font-semibold text-slate-900">
                        <span>{r.task_number || r.task_id.slice(0, 10)}</span>
                        {r.repeat_count > 1 && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-800">
                            ซ้ำ {r.repeat_count}×
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="max-w-[180px] truncate px-3.5 py-2 font-medium text-slate-800">
                      {r.factory_name}
                    </td>
                    <td className="px-3.5 py-2">
                      <div className="font-semibold text-slate-900">{r.sku}</div>
                      {r.product_name !== r.sku && (
                        <div className="max-w-[150px] truncate text-[11px] text-slate-500">
                          {r.product_name}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2 text-slate-700">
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
                          {r.recovered_on ?? "ได้คืนแล้ว"}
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
                        <span className="font-bold text-teal-700">
                          {formatDays(r.days_to_recover)}
                        </span>
                      ) : r.status === "waiting" || r.status === "proposed" ? (
                        <span
                          className={`font-bold ${
                            (r.days_waiting ?? 0) > 90
                              ? "text-rose-700"
                              : (r.days_waiting ?? 0) > 30
                                ? "text-amber-700"
                                : "text-sky-700"
                          }`}
                        >
                          ค้าง {formatDays(r.days_waiting)}
                        </span>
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
                        </span>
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
                          {r.follow_up_count > 0 ? `ตาม ${r.follow_up_count}×` : "คุย / ตามงาน"}
                        </span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
