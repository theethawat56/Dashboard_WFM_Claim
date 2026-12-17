"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Package,
  RefreshCw,
  Search,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  computeQualityGrade,
  type PoQualityCaseRow,
  type PoQualityLine,
  type PoQualityResponse,
  type PoQualityRow,
  type QualityGrade,
} from "@/types/poQuality";
import { PoLotTrendChart, type LotTrendPoint } from "./PoLotTrendChart";

type SortKey = "rate_desc" | "date_desc" | "claims_desc" | "qty_desc";
type GradeFilter = "all" | "problem" | QualityGrade;

const GRADE_META: Record<
  QualityGrade,
  {
    label: string;
    short: string;
    badge: string;
    bar: string;
    text: string;
    dot: string;
  }
> = {
  critical: {
    label: "วิกฤต (≥10%)",
    short: "วิกฤต",
    badge: "bg-red-50 text-red-700 border-red-200",
    bar: "bg-red-500",
    text: "text-red-700",
    dot: "bg-red-500",
  },
  warning: {
    label: "น่ากังวล (5–10%)",
    short: "น่ากังวล",
    badge: "bg-orange-50 text-orange-700 border-orange-200",
    bar: "bg-orange-500",
    text: "text-orange-700",
    dot: "bg-orange-500",
  },
  watch: {
    label: "เฝ้าระวัง (2–5%)",
    short: "เฝ้าระวัง",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    bar: "bg-amber-500",
    text: "text-amber-800",
    dot: "bg-amber-500",
  },
  good: {
    label: "ดี (<2%)",
    short: "ดี",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    bar: "bg-emerald-500",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
  },
  none: {
    label: "ไม่มีเคลม (0%)",
    short: "ปกติ 0%",
    badge: "bg-slate-100 text-slate-600 border-slate-200",
    bar: "bg-slate-300",
    text: "text-slate-600",
    dot: "bg-slate-400",
  },
};

function fmtNum(n: number): string {
  return n.toLocaleString("th-TH");
}

function fmtMoney(n: number): string {
  return n.toLocaleString("th-TH", { maximumFractionDigits: 0 });
}

function fmtThaiDate(ymd: string | null): string {
  if (!ymd) return "—";
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return ymd;
  const months = [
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
  const monthIdx = Number(m[2]) - 1;
  return `${Number(m[3])} ${months[monthIdx] ?? m[2]} ${Number(m[1]) + 543}`;
}

function fmtAge(months: number | null): string {
  if (months == null) return "";
  if (months < 1) return "น้อยกว่า 1 เดือน";
  if (months < 12) return `ผ่านมา ${months.toFixed(0)} เดือน`;
  const yrs = Math.floor(months / 12);
  const rem = Math.round(months % 12);
  return rem > 0 ? `ผ่านมา ${yrs} ปี ${rem} ด.` : `ผ่านมา ${yrs} ปี`;
}

/** When a specific SKU is selected, compute the row's metrics scoped to that SKU so lot comparison is exact. */
function scopedRowMetrics(po: PoQualityRow, selectedSku: string) {
  if (!selectedSku) {
    return {
      quantity: po.total_quantity,
      claim_count: po.claim_count,
      repair_count: po.repair_count,
      claim_rate_pct: po.claim_rate_pct,
      issue_rate_pct: po.issue_rate_pct,
      damage_claim: po.damage_claim,
      small_lot: po.small_lot,
      quality_grade: po.quality_grade,
      top_symptoms: po.top_symptoms,
      lines: po.lines,
    };
  }
  const line = po.lines.find((l) => l.sku === selectedSku);
  if (!line) {
    return {
      quantity: 0,
      claim_count: 0,
      repair_count: 0,
      claim_rate_pct: 0,
      issue_rate_pct: 0,
      damage_claim: 0,
      small_lot: true,
      quality_grade: "none" as QualityGrade,
      top_symptoms: [],
      lines: [] as PoQualityLine[],
    };
  }
  return {
    quantity: line.quantity,
    claim_count: line.claim_count,
    repair_count: line.repair_count,
    claim_rate_pct: line.claim_rate_pct,
    issue_rate_pct: line.issue_rate_pct,
    damage_claim: line.damage_claim,
    small_lot: line.quantity < 10,
    quality_grade: computeQualityGrade(line.claim_count, line.claim_rate_pct),
    top_symptoms: line.top_symptoms,
    lines: [line],
  };
}

export function PoQualityClient() {
  const [data, setData] = useState<PoQualityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  // Filters
  const [warrantyOnly, setWarrantyOnly] = useState(true);
  const [year, setYear] = useState<string>("all");
  const [supplier, setSupplier] = useState<string>("");
  const [sku, setSku] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>("all");
  const [hideSmallLots, setHideSmallLots] = useState<boolean>(true);
  const [sortBy, setSortBy] = useState<SortKey>("rate_desc");
  const [showTrend, setShowTrend] = useState<boolean>(true);

  // Expanded PO + lazy-loaded cases
  const [expandedPoIds, setExpandedPoIds] = useState<Set<number>>(new Set());
  const [casesByKey, setCasesByKey] = useState<Record<string, PoQualityCaseRow[]>>({});
  const [casesLoadingKey, setCasesLoadingKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        warrantyOnly: warrantyOnly ? "1" : "0",
      });
      if (year !== "all") qs.set("year", year);
      const res = await fetch(`/api/dashboard/po-quality?${qs}`);
      if (!res.ok) throw new Error("โหลดข้อมูลคุณภาพล็อต PO ไม่สำเร็จ");
      const json = (await res.json()) as PoQualityResponse;
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setLoading(false);
    }
  }, [warrantyOnly, year]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Clear cached case lists when warranty filter toggles
  useEffect(() => {
    setCasesByKey({});
  }, [warrantyOnly]);

  const handleSyncPos = async () => {
    setSyncing(true);
    setSyncNote(null);
    try {
      const res = await fetch("/api/sync/purchase-orders", { method: "POST" });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        throw new Error(json.error ?? "ซิงก์ PO ไม่สำเร็จ");
      }
      setSyncNote(`อัปเดตแล้ว · PO ต่างประเทศ ${fmtNum(json.stored ?? 0)} ใบ · จับคู่ ${fmtNum(json.matched ?? 0)} เคส`);
      await loadData();
    } catch (e) {
      setSyncNote(e instanceof Error ? e.message : "ซิงก์ไม่สำเร็จ");
    } finally {
      setSyncing(false);
    }
  };

  // Base filtered rows (before grade filter, so grade pills show accurate counts)
  const baseRows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.pos
      .map((po) => ({ po, metrics: scopedRowMetrics(po, sku) }))
      .filter(({ po, metrics }) => {
        if (sku && metrics.quantity === 0) return false;
        if (supplier && po.supplier_name !== supplier) return false;
        if (hideSmallLots && metrics.small_lot) return false;
        if (q) {
          const hitPo =
            po.po_code.toLowerCase().includes(q) ||
            po.po_number.toLowerCase().includes(q) ||
            po.reference.toLowerCase().includes(q) ||
            po.supplier_name.toLowerCase().includes(q);
          const hitLine = metrics.lines.some(
            (l) =>
              l.sku.toLowerCase().includes(q) ||
              l.product_name.toLowerCase().includes(q)
          );
          if (!hitPo && !hitLine) return false;
        }
        return true;
      });
  }, [data, sku, supplier, hideSmallLots, search]);

  // Grade counts for pills & KPI cards
  const summary = useMemo(() => {
    const counts: Record<QualityGrade, number> = {
      critical: 0,
      warning: 0,
      watch: 0,
      good: 0,
      none: 0,
    };
    let totalQty = 0;
    let totalClaims = 0;
    let totalRepairs = 0;
    let totalDamage = 0;

    for (const { metrics } of baseRows) {
      counts[metrics.quality_grade] += 1;
      totalQty += metrics.quantity;
      totalClaims += metrics.claim_count;
      totalRepairs += metrics.repair_count;
      totalDamage += metrics.damage_claim;
    }

    const avgClaimRate = totalQty > 0 ? (totalClaims * 100) / totalQty : 0;
    const problemCount = counts.critical + counts.warning;
    const healthyCount = counts.good + counts.none;

    return {
      poCount: baseRows.length,
      totalQty,
      totalClaims,
      totalRepairs,
      totalDamage,
      avgClaimRate,
      problemCount,
      healthyCount,
      counts,
    };
  }, [baseRows]);

  // Final filtered + sorted rows
  const visibleRows = useMemo(() => {
    const filtered = baseRows.filter(({ metrics }) => {
      if (gradeFilter === "all") return true;
      if (gradeFilter === "problem") {
        return metrics.quality_grade === "critical" || metrics.quality_grade === "warning";
      }
      return metrics.quality_grade === gradeFilter;
    });

    filtered.sort((a, b) => {
      if (sortBy === "date_desc") {
        return (
          (b.po.po_date ?? "").localeCompare(a.po.po_date ?? "") ||
          b.metrics.claim_rate_pct - a.metrics.claim_rate_pct
        );
      }
      if (sortBy === "claims_desc") {
        return (
          b.metrics.claim_count - a.metrics.claim_count ||
          b.metrics.claim_rate_pct - a.metrics.claim_rate_pct
        );
      }
      if (sortBy === "qty_desc") {
        return (
          b.metrics.quantity - a.metrics.quantity ||
          b.metrics.claim_rate_pct - a.metrics.claim_rate_pct
        );
      }
      // Default: rate_desc (highest claim rate first, then more claims, then newest)
      return (
        b.metrics.claim_rate_pct - a.metrics.claim_rate_pct ||
        b.metrics.claim_count - a.metrics.claim_count ||
        (b.po.po_date ?? "").localeCompare(a.po.po_date ?? "")
      );
    });

    return filtered;
  }, [baseRows, gradeFilter, sortBy]);

  // Lot-by-lot chronological trend points (when SKU or Supplier is selected, or top 20 latest)
  const trendPoints: LotTrendPoint[] = useMemo(() => {
    if (!sku && !supplier) return [];
    const chronological = [...baseRows]
      .filter(({ po }) => Boolean(po.po_date))
      .sort((a, b) => (a.po.po_date ?? "").localeCompare(b.po.po_date ?? ""))
      .slice(-20);
    return chronological.map(({ po, metrics }) => ({
      po_id: po.po_id,
      po_code: po.po_code,
      po_date: po.po_date ?? "",
      label: po.po_date ? `${po.po_date.slice(2, 7)} · ${po.po_code.slice(-6)}` : po.po_code.slice(0, 10),
      quantity: metrics.quantity,
      claim_count: metrics.claim_count,
      repair_count: metrics.repair_count,
      claim_rate_pct: metrics.claim_rate_pct,
      quality_grade: metrics.quality_grade,
    }));
  }, [baseRows, sku, supplier]);

  const toggleExpand = (poId: number) => {
    setExpandedPoIds((prev) => {
      const next = new Set(prev);
      if (next.has(poId)) next.delete(poId);
      else next.add(poId);
      return next;
    });
  };

  const loadPoCases = async (poId: number, filterSku?: string) => {
    const key = `${poId}::${filterSku ?? ""}`;
    if (casesByKey[key]) return;
    setCasesLoadingKey(key);
    try {
      const qs = new URLSearchParams({
        poId: String(poId),
        warrantyOnly: warrantyOnly ? "1" : "0",
      });
      if (filterSku) qs.set("sku", filterSku);
      const res = await fetch(`/api/dashboard/po-quality?${qs}`);
      if (!res.ok) throw new Error("โหลดรายชื่อเคสไม่สำเร็จ");
      const json = (await res.json()) as { cases: PoQualityCaseRow[] };
      setCasesByKey((prev) => ({ ...prev, [key]: json.cases ?? [] }));
    } catch (e) {
      console.error(e);
    } finally {
      setCasesLoadingKey(null);
    }
  };

  const selectedSkuInfo = useMemo(
    () => (sku && data ? data.skus.find((s) => s.sku === sku) : null),
    [sku, data]
  );

  const hasActiveFilters =
    Boolean(supplier) || Boolean(sku) || Boolean(search.trim()) || gradeFilter !== "all" || year !== "all";

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 lg:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              กลับหน้า Dashboard
            </Link>
            <div>
              <h1 className="text-lg font-semibold text-slate-900 sm:text-xl">
                คุณภาพสินค้าตามล็อต PO (PO Claim Rate)
              </h1>
              <p className="text-xs text-slate-500">
                ดู Claim Rate แยกรายใบสั่งซื้อ (PO) เพื่อประเมินคุณภาพแต่ละล็อตนำเข้า · แยกเฉพาะ PO ต่างประเทศที่รับของแล้ว
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {data?.last_synced_at && (
              <span className="hidden text-xs text-slate-400 md:inline">
                ซิงก์ PO ล่าสุด: {data.last_synced_at.slice(0, 16).replace("T", " ")}
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={syncing}
              onClick={handleSyncPos}
              className="gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "กำลังซิงก์ PO..." : "ซิงก์ PO ล่าสุด"}
            </Button>
          </div>
        </div>
        {syncNote && (
          <div className="border-t border-slate-100 bg-slate-50 px-6 py-1.5 text-center text-xs text-slate-700">
            {syncNote}
          </div>
        )}
      </header>

      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 lg:px-6">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* 4 Summary KPI Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card
            onClick={() => setGradeFilter("all")}
            className={`cursor-pointer border transition hover:shadow-sm ${
              gradeFilter === "all" ? "border-slate-900 ring-1 ring-slate-900" : "border-slate-200"
            }`}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>จำนวนล็อต PO</span>
                <Package className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {loading ? "…" : fmtNum(summary.poCount)}
                <span className="ml-1 text-sm font-normal text-slate-500">ใบ</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                นำเข้ารวม {fmtNum(summary.totalQty)} ชิ้น
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Claim Rate เฉลี่ย</span>
                <TrendingUp className="h-4 w-4 text-blue-500" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {loading ? "…" : `${summary.avgClaimRate.toFixed(2)}%`}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                เคลม <span className="font-medium text-slate-700">{fmtNum(summary.totalClaims)}</span> · ซ่อม{" "}
                <span className="font-medium text-slate-700">{fmtNum(summary.totalRepairs)}</span> เคส
              </p>
            </CardContent>
          </Card>

          <Card
            onClick={() => setGradeFilter(gradeFilter === "problem" ? "all" : "problem")}
            className={`cursor-pointer border transition hover:shadow-sm ${
              gradeFilter === "problem" || gradeFilter === "critical" || gradeFilter === "warning"
                ? "border-red-500 bg-red-50/40 ring-1 ring-red-500"
                : "border-red-200 bg-white"
            }`}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-red-700">
                <span>ล็อตมีปัญหา (≥ 5%)</span>
                <AlertTriangle className="h-4 w-4 text-red-500" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-red-700">
                {loading ? "…" : fmtNum(summary.problemCount)}
                <span className="ml-1 text-sm font-normal text-red-600">ใบ</span>
              </p>
              <p className="mt-1 text-xs text-red-600/90">
                วิกฤต ≥10%: {summary.counts.critical} · น่ากังวล 5–10%: {summary.counts.warning}
              </p>
            </CardContent>
          </Card>

          <Card
            onClick={() => setGradeFilter(gradeFilter === "good" ? "all" : "good")}
            className={`cursor-pointer border transition hover:shadow-sm ${
              gradeFilter === "good" || gradeFilter === "none"
                ? "border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500"
                : "border-emerald-200 bg-white"
            }`}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-emerald-700">
                <span>ล็อตคุณภาพดี (&lt; 2%)</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-emerald-700">
                {loading ? "…" : fmtNum(summary.healthyCount)}
                <span className="ml-1 text-sm font-normal text-emerald-600">ใบ</span>
              </p>
              <p className="mt-1 text-xs text-emerald-700/80">
                ไม่มีเคลม 0%: {summary.counts.none} · ดี &lt;2%: {summary.counts.good}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Filter & Sort Toolbar */}
        <Card className="border-slate-200 bg-white">
          <CardContent className="space-y-3 p-4">
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-12">
              {/* Search */}
              <div className="relative lg:col-span-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ค้นหาเลข PO, SKU, ชื่อรุ่น, โรงงาน..."
                  className="h-9 w-full rounded-md border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
                />
              </div>

              {/* Supplier */}
              <div className="lg:col-span-3">
                <select
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-800 focus:border-slate-400 focus:outline-none"
                >
                  <option value="">ทุกโรงงาน / Supplier ({data?.suppliers.length ?? 0})</option>
                  {data?.suppliers.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name} ({s.po_count} PO · {s.claim_count} เคลม)
                    </option>
                  ))}
                </select>
              </div>

              {/* SKU */}
              <div className="lg:col-span-3">
                <select
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-800 focus:border-slate-400 focus:outline-none"
                >
                  <option value="">ทุกรุ่นสินค้า / SKU ({data?.skus.length ?? 0})</option>
                  {data?.skus.map((s) => (
                    <option key={s.sku} value={s.sku}>
                      {s.sku} — {s.product_name.slice(0, 32)} ({s.po_count} PO)
                    </option>
                  ))}
                </select>
              </div>

              {/* Year + Sort */}
              <div className="flex gap-2 lg:col-span-3">
                <select
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="h-9 w-28 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-800 focus:border-slate-400 focus:outline-none"
                >
                  <option value="all">ทุกปี</option>
                  <option value="2026">ปี 2026</option>
                  <option value="2025">ปี 2025</option>
                  <option value="2024">ปี 2024</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="h-9 flex-1 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-800 focus:border-slate-400 focus:outline-none"
                >
                  <option value="rate_desc">เรียง: Claim Rate สูง→ต่ำ</option>
                  <option value="date_desc">เรียง: วันที่ PO ล่าสุด</option>
                  <option value="claims_desc">เรียง: จำนวนเคลมมากสุด</option>
                  <option value="qty_desc">เรียง: จำนวนนำเข้ามากสุด</option>
                </select>
              </div>
            </div>

            {/* Quality Grade Quick Pills + Checkboxes */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "all", label: `ทั้งหมด (${summary.poCount})` },
                    { key: "critical", label: `วิกฤต ≥10% (${summary.counts.critical})` },
                    { key: "warning", label: `น่ากังวล 5–10% (${summary.counts.warning})` },
                    { key: "watch", label: `เฝ้าระวัง 2–5% (${summary.counts.watch})` },
                    { key: "good", label: `ดี <2% (${summary.counts.good})` },
                    { key: "none", label: `ปกติ 0% (${summary.counts.none})` },
                  ] as { key: GradeFilter; label: string }[]
                ).map((pill) => {
                  const active = gradeFilter === pill.key;
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => setGradeFilter(pill.key)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                        active
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={warrantyOnly}
                    onChange={(e) => setWarrantyOnly(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  เฉพาะในประกัน (≤365 วัน)
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={hideSmallLots}
                    onChange={(e) => setHideSmallLots(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  ซ่อนล็อตเล็ก (&lt;10 ชิ้น)
                </label>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSupplier("");
                      setSku("");
                      setSearch("");
                      setGradeFilter("all");
                      setYear("all");
                    }}
                    className="font-medium text-blue-600 hover:underline"
                  >
                    ล้างตัวกรอง
                  </button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Lot-by-Lot Trend Chart when SKU or Supplier is chosen */}
        {(sku || supplier) && trendPoints.length > 0 && showTrend && (
          <PoLotTrendChart
            title={
              sku
                ? `เปรียบเทียบคุณภาพแต่ละล็อต PO ของรุ่น ${sku}${selectedSkuInfo ? ` — ${selectedSkuInfo.product_name}` : ""}`
                : `แนวโน้ม Claim Rate แต่ละล็อต PO ของ ${supplier}`
            }
            subtitle="เรียงตามเวลา (เก่า → ใหม่) เพื่อดูว่าล็อตหลัง ๆ คุณภาพดีขึ้นหรือแย่ลง · คลิกที่แท่งกราฟเพื่อกางดูรายละเอียด PO นั้นได้"
            points={trendPoints}
            onSelectPo={(poId) => {
              setExpandedPoIds((prev) => new Set(prev).add(poId));
              document.getElementById(`po-card-${poId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
          />
        )}

        {/* Helpful tip when viewing all */}
        {!sku && !supplier && !loading && visibleRows.length > 0 && (
          <div className="flex items-center justify-between rounded-lg border border-blue-100 bg-blue-50/70 px-4 py-2.5 text-xs text-blue-800">
            <span>
              <strong>ทิป:</strong> คลิกที่ชื่อ <strong>SKU</strong> บนการ์ด PO ใดก็ได้ (หรือเลือกจากช่องรุ่นสินค้าด้านบน) เพื่อดูกราฟเปรียบเทียบคุณภาพแต่ละล็อตของรุ่นนั้นเรียงตามเวลา
            </span>
            <button
              type="button"
              onClick={() => setShowTrend((v) => !v)}
              className="hidden text-blue-700 hover:underline"
            >
              สลับกราฟ
            </button>
          </div>
        )}

        {/* Main PO Lot List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : visibleRows.length === 0 ? (
          <Card className="border-slate-200 bg-white">
            <CardContent className="py-12 text-center text-sm text-slate-500">
              ไม่พบใบสั่งซื้อ (PO) ที่ตรงกับเงื่อนไขที่เลือก
              {hideSmallLots && (
                <p className="mt-2 text-xs text-slate-400">
                  ลองเอาติ๊ก &ldquo;ซ่อนล็อตเล็ก (&lt;10 ชิ้น)&rdquo; ออก หรือกดล้างตัวกรอง
                </p>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between px-1 text-xs text-slate-500">
              <span>แสดง {fmtNum(visibleRows.length)} ใบสั่งซื้อ</span>
              <span>คลิกแต่ละใบเพื่อดูรายละเอียดราย SKU และรายชื่อเคสเคลม</span>
            </div>

            {visibleRows.map(({ po, metrics }) => {
              const grade = GRADE_META[metrics.quality_grade];
              const isExpanded = expandedPoIds.has(po.po_id);
              const caseKey = `${po.po_id}::${sku}`;
              const loadedCases = casesByKey[caseKey];
              const barWidth = Math.min(100, Math.max(metrics.claim_rate_pct > 0 ? 3 : 0, metrics.claim_rate_pct * 4));

              return (
                <div
                  key={po.po_id}
                  id={`po-card-${po.po_id}`}
                  className={`overflow-hidden rounded-xl border bg-white transition ${
                    isExpanded ? "border-slate-400 shadow-sm" : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  {/* Summary Header Row */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleExpand(po.po_id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleExpand(po.po_id);
                      }
                    }}
                    className="flex cursor-pointer flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    {/* Left: Grade + PO Info + SKUs + Symptoms */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-slate-400">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>

                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${grade.badge}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${grade.dot}`} />
                          {grade.short}
                        </span>

                        <span className="font-mono text-sm font-bold text-slate-900">
                          {po.po_code}
                        </span>

                        {po.reference && po.reference !== "-" && po.po_number && po.po_code !== po.po_number && (
                          <span className="font-mono text-xs text-slate-400">
                            ({po.po_number})
                          </span>
                        )}

                        <span className="text-xs text-slate-500">
                          · {fmtThaiDate(po.po_date)}
                        </span>

                        {po.months_since_po != null && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                            {fmtAge(po.months_since_po)}
                          </span>
                        )}

                        {metrics.small_lot && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
                            ล็อตเล็ก
                          </span>
                        )}
                      </div>

                      <div className="pl-6 text-xs font-medium text-slate-600">
                        {po.supplier_name || "ไม่ระบุโรงงาน"}
                        {po.status === "Partial Transfer" && (
                          <span className="ml-2 rounded bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-700">
                            รับของบางส่วน
                          </span>
                        )}
                      </div>

                      {/* SKU Chips (click to compare lot-by-lot!) */}
                      <div className="flex flex-wrap items-center gap-1.5 pl-6">
                        {metrics.lines.slice(0, 5).map((line) => (
                          <button
                            key={line.sku}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSku(sku === line.sku ? "" : line.sku);
                            }}
                            title="คลิกเพื่อเปรียบเทียบทุก PO ของรุ่นนี้"
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition ${
                              sku === line.sku
                                ? "border-blue-600 bg-blue-600 text-white"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                            }`}
                          >
                            <span className="font-mono font-medium">{line.sku}</span>
                            <span className="max-w-[160px] truncate opacity-80">
                              {line.product_name !== line.sku ? line.product_name : ""}
                            </span>
                            <span className="opacity-70">×{fmtNum(line.quantity)}</span>
                          </button>
                        ))}
                        {metrics.lines.length > 5 && (
                          <span className="text-[11px] text-slate-400">
                            +{metrics.lines.length - 5} รุ่น
                          </span>
                        )}
                      </div>

                      {/* Top symptoms in this lot */}
                      {metrics.top_symptoms.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pl-6 pt-0.5">
                          <span className="text-[11px] text-slate-400">อาการที่พบบ่อย:</span>
                          {metrics.top_symptoms.map((sym) => (
                            <span
                              key={sym.symptom}
                              title={sym.symptom}
                              className="max-w-[240px] truncate rounded bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700"
                            >
                              {sym.symptom} ({sym.count})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Right: Metrics & Visual Rate Bar */}
                    <div className="flex shrink-0 items-center justify-between gap-5 border-t border-slate-100 pt-3 pl-6 lg:border-t-0 lg:pt-0 lg:pl-0">
                      <div className="grid grid-cols-3 gap-4 text-right">
                        <div>
                          <p className="text-[11px] text-slate-400">นำเข้า</p>
                          <p className="text-sm font-semibold text-slate-900">
                            {fmtNum(metrics.quantity)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-400">เคลม (CLM)</p>
                          <p
                            className={`text-sm font-semibold ${
                              metrics.claim_count > 0 ? "text-red-700" : "text-slate-400"
                            }`}
                          >
                            {fmtNum(metrics.claim_count)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-400">ซ่อม (MNT)</p>
                          <p className="text-sm font-medium text-slate-600">
                            {fmtNum(metrics.repair_count)}
                          </p>
                        </div>
                      </div>

                      <div className="w-36 text-right">
                        <div className="flex items-baseline justify-end gap-1">
                          <span className={`text-xl font-bold tabular-nums ${grade.text}`}>
                            {metrics.claim_rate_pct.toFixed(2)}%
                          </span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all ${grade.bar}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          รวมซ่อม+เคลม {metrics.issue_rate_pct.toFixed(1)}%
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Detail Panel */}
                  {isExpanded && (
                    <div className="border-t border-slate-200 bg-slate-50/70 p-4 space-y-4">
                      {/* Per-SKU Breakdown Table */}
                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                            <tr>
                              <th className="px-3 py-2">SKU / รุ่นสินค้า</th>
                              <th className="px-3 py-2 text-right">นำเข้า</th>
                              <th className="px-3 py-2 text-right">เคลม</th>
                              <th className="px-3 py-2 text-right">ซ่อม</th>
                              <th className="px-3 py-2 text-right">Claim Rate</th>
                              <th className="px-3 py-2 text-right">มูลค่าเคลม (บาท)</th>
                              <th className="px-3 py-2">อาการเสียหลักในล็อต</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {metrics.lines.map((line) => {
                              const lg = GRADE_META[line.quality_grade];
                              return (
                                <tr key={line.sku} className="hover:bg-slate-50/80">
                                  <td className="px-3 py-2">
                                    <button
                                      type="button"
                                      onClick={() => setSku(sku === line.sku ? "" : line.sku)}
                                      className="text-left hover:underline"
                                    >
                                      <span className="font-mono font-semibold text-slate-900">
                                        {line.sku}
                                      </span>
                                      {line.product_name !== line.sku && (
                                        <span className="ml-1.5 text-slate-600">
                                          {line.product_name}
                                        </span>
                                      )}
                                    </button>
                                  </td>
                                  <td className="px-3 py-2 text-right font-medium text-slate-900">
                                    {fmtNum(line.quantity)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold text-red-700">
                                    {fmtNum(line.claim_count)}
                                  </td>
                                  <td className="px-3 py-2 text-right text-slate-600">
                                    {fmtNum(line.repair_count)}
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    <span
                                      className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${lg.badge}`}
                                    >
                                      {line.claim_rate_pct.toFixed(2)}%
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-right text-slate-700">
                                    {line.damage_claim > 0 ? `฿${fmtMoney(line.damage_claim)}` : "—"}
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">
                                    {line.top_symptoms.length > 0
                                      ? line.top_symptoms
                                          .map((s) => `${s.symptom} (${s.count})`)
                                          .join(", ")
                                      : "—"}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Lazy-loaded Case List */}
                      {metrics.claim_count + metrics.repair_count > 0 && (
                        <div>
                          {!loadedCases ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={casesLoadingKey === caseKey}
                              onClick={() => loadPoCases(po.po_id, sku || undefined)}
                              className="bg-white text-xs"
                            >
                              {casesLoadingKey === caseKey
                                ? "กำลังโหลดรายชื่อเคส..."
                                : `ดูรายชื่อเคสในล็อตนี้ (${fmtNum(metrics.claim_count)} เคลม · ${fmtNum(metrics.repair_count)} ซ่อม)`}
                            </Button>
                          ) : (
                            <div className="space-y-2">
                              <p className="text-xs font-semibold text-slate-700">
                                รายชื่อเคสที่จับคู่กับ PO นี้ ({fmtNum(loadedCases.length)} รายการ)
                              </p>
                              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                                <table className="w-full text-left text-xs">
                                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                                    <tr>
                                      <th className="px-3 py-1.5">เลขเคส</th>
                                      <th className="px-3 py-1.5">ประเภท</th>
                                      <th className="px-3 py-1.5">SKU</th>
                                      <th className="px-3 py-1.5">Serial</th>
                                      <th className="px-3 py-1.5">วันที่เปิดเคส</th>
                                      <th className="px-3 py-1.5">เริ่มประกัน</th>
                                      <th className="px-3 py-1.5">อาการเสีย</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {loadedCases.map((c) => (
                                      <tr key={c.task_id} className="hover:bg-slate-50">
                                        <td className="px-3 py-1.5 font-mono font-medium text-slate-900">
                                          {c.task_number}
                                        </td>
                                        <td className="px-3 py-1.5">
                                          <span
                                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                              c.task_type === "claim"
                                                ? "bg-red-50 text-red-700"
                                                : "bg-slate-100 text-slate-600"
                                            }`}
                                          >
                                            {c.task_type === "claim" ? "เคลม" : "ซ่อม"}
                                          </span>
                                        </td>
                                        <td className="px-3 py-1.5 font-mono text-slate-700">
                                          {c.sku}
                                        </td>
                                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                                          {c.product_serial || "—"}
                                        </td>
                                        <td className="px-3 py-1.5 text-slate-600">
                                          {c.opened_on || "—"}
                                        </td>
                                        <td className="px-3 py-1.5 text-slate-600">
                                          {c.warranty_start_date || "—"}
                                        </td>
                                        <td className="px-3 py-1.5 text-slate-700">
                                          {c.issue_group || c.issue_description || "—"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
