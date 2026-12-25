"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Layers,
  Package,
  RefreshCw,
  Search,
  TrendingDown,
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
  type PoSymptomCount,
  type QualityGrade,
} from "@/types/poQuality";
import { PoLotTrendChart, type LotTrendPoint } from "./PoLotTrendChart";

type ViewMode = "product" | "po";
type SortKey = "rate_desc" | "claims_desc" | "date_desc" | "qty_desc" | "lots_desc";
type GradeFilter = "all" | "problem" | QualityGrade;

interface ProductLotItem {
  po_id: number;
  po_code: string;
  po_number: string;
  po_date: string | null;
  months_since_po: number | null;
  status: string;
  supplier_name: string;
  quantity: number;
  unit_cost: number;
  claim_count: number;
  repair_count: number;
  claim_rate_pct: number;
  issue_rate_pct: number;
  damage_claim: number;
  small_lot: boolean;
  quality_grade: QualityGrade;
  top_symptoms: PoSymptomCount[];
}

interface ProductQualityGroup {
  sku: string;
  merged_skus: string[];
  product_name: string;
  suppliers: string[];
  lots: ProductLotItem[]; // sorted newest -> oldest for table
  lotsChrono: ProductLotItem[]; // sorted oldest -> newest for chart & strip
  total_quantity: number;
  claim_count: number;
  repair_count: number;
  claim_rate_pct: number;
  issue_rate_pct: number;
  damage_claim: number;
  quality_grade: QualityGrade;
  worst_lot_rate: number;
  problem_lot_count: number;
  latest_po_date: string | null;
  top_symptoms: PoSymptomCount[];
  trend: "improving" | "worsening" | "stable" | null;
}

const GRADE_META: Record<
  QualityGrade,
  {
    label: string;
    short: string;
    badge: string;
    pillBg: string;
    bar: string;
    text: string;
    dot: string;
  }
> = {
  critical: {
    label: "วิกฤต (≥10%)",
    short: "วิกฤต",
    badge: "bg-red-50 text-red-700 border-red-200",
    pillBg: "bg-red-50 border-red-200 text-red-800 hover:bg-red-100",
    bar: "bg-red-500",
    text: "text-red-700",
    dot: "bg-red-500",
  },
  warning: {
    label: "น่ากังวล (5–10%)",
    short: "น่ากังวล",
    badge: "bg-orange-50 text-orange-700 border-orange-200",
    pillBg: "bg-orange-50 border-orange-200 text-orange-800 hover:bg-orange-100",
    bar: "bg-orange-500",
    text: "text-orange-700",
    dot: "bg-orange-500",
  },
  watch: {
    label: "เฝ้าระวัง (2–5%)",
    short: "เฝ้าระวัง",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    pillBg: "bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100",
    bar: "bg-amber-500",
    text: "text-amber-800",
    dot: "bg-amber-500",
  },
  good: {
    label: "ดี (<2%)",
    short: "ดี",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    pillBg: "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100",
    bar: "bg-emerald-500",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
  },
  none: {
    label: "ไม่มีเคลม (0%)",
    short: "ปกติ 0%",
    badge: "bg-slate-100 text-slate-600 border-slate-200",
    pillBg: "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100",
    bar: "bg-slate-300",
    text: "text-slate-600",
    dot: "bg-slate-400",
  },
};

const THAI_MONTHS = [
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

const CURRENT_YEAR = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok",
  year: "numeric",
}).format(new Date());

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
  const monthIdx = Number(m[2]) - 1;
  return `${Number(m[3])} ${THAI_MONTHS[monthIdx] ?? m[2]} ${Number(m[1]) + 543}`;
}

function fmtShortMonth(ymd: string | null): string {
  if (!ymd) return "—";
  const m = ymd.match(/^(\d{4})-(\d{2})/);
  if (!m) return ymd;
  const monthIdx = Number(m[2]) - 1;
  const yrShort = String(Number(m[1]) + 543).slice(-2);
  return `${THAI_MONTHS[monthIdx] ?? m[2]} ${yrShort}`;
}

function fmtChartLabel(poDate: string | null, poCode: string): string {
  const shortCode = poCode.length > 7 ? poCode.slice(-6) : poCode;
  if (!poDate || !/^\d{4}-\d{2}/.test(poDate)) return shortCode;
  return `${poDate.slice(5, 7)}/${poDate.slice(2, 4)} · ${shortCode}`;
}

function fmtAge(months: number | null): string {
  if (months == null) return "";
  if (months < 1) return "<1 ด.";
  if (months < 12) return `${months.toFixed(0)} เดือน`;
  const yrs = Math.floor(months / 12);
  const rem = Math.round(months % 12);
  return rem > 0 ? `${yrs} ปี ${rem} ด.` : `${yrs} ปี`;
}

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

  // View mode: default to "product" (รายสินค้า) as requested!
  const [viewMode, setViewMode] = useState<ViewMode>("product");

  // Filters
  const [warrantyOnly, setWarrantyOnly] = useState(true);
  const [year, setYear] = useState<string>(CURRENT_YEAR);
  const [supplier, setSupplier] = useState<string>("");
  const [sku, setSku] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>("all");
  const [hideSmallLots, setHideSmallLots] = useState<boolean>(true);
  const [sortBy, setSortBy] = useState<SortKey>("claims_desc");

  // Expanded state + lazy-loaded cases
  const [expandedSkus, setExpandedSkus] = useState<Set<string>>(new Set());
  const [expandedPoIds, setExpandedPoIds] = useState<Set<number>>(new Set());
  const [openCaseKeys, setOpenCaseKeys] = useState<Set<string>>(new Set());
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

  useEffect(() => {
    setCasesByKey({});
    setOpenCaseKeys(new Set());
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
      setSyncNote(
        `อัปเดตแล้ว · PO ต่างประเทศ ${fmtNum(json.stored ?? 0)} ใบ · จับคู่ ${fmtNum(json.matched ?? 0)} เคส`
      );
      await loadData();
    } catch (e) {
      setSyncNote(e instanceof Error ? e.message : "ซิงก์ไม่สำเร็จ");
    } finally {
      setSyncing(false);
    }
  };

  const toggleCasesDrawer = async (poId: number, filterSku?: string) => {
    const key = `${poId}::${filterSku ?? ""}`;
    if (openCaseKeys.has(key)) {
      setOpenCaseKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      return;
    }
    setOpenCaseKeys((prev) => new Set(prev).add(key));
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

  // ---------- PRODUCT-GROUPED DATA (รายสินค้า) ----------
  const baseProducts = useMemo<ProductQualityGroup[]>(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const map = new Map<
      string,
      {
        sku: string;
        merged_skus: Set<string>;
        product_name: string;
        suppliers: Set<string>;
        lots: ProductLotItem[];
        symptomMap: Map<string, number>;
      }
    >();

    for (const po of data.pos) {
      if (supplier && po.supplier_name !== supplier) continue;
      for (const line of po.lines) {
        if (sku && line.sku !== sku) continue;
        if (hideSmallLots && line.quantity < 10) continue;
        if (q) {
          const hit =
            line.sku.toLowerCase().includes(q) ||
            (line.merged_skus ?? []).some((a) => a.toLowerCase().includes(q)) ||
            line.product_name.toLowerCase().includes(q) ||
            po.po_code.toLowerCase().includes(q) ||
            po.po_number.toLowerCase().includes(q) ||
            po.supplier_name.toLowerCase().includes(q);
          if (!hit) continue;
        }

        let entry = map.get(line.sku);
        if (!entry) {
          entry = {
            sku: line.sku,
            merged_skus: new Set<string>(),
            product_name: line.product_name,
            suppliers: new Set<string>(),
            lots: [],
            symptomMap: new Map<string, number>(),
          };
          map.set(line.sku, entry);
        }
        for (const alias of line.merged_skus ?? []) entry.merged_skus.add(alias);
        if (entry.product_name === line.sku && line.product_name !== line.sku) {
          entry.product_name = line.product_name;
        }
        if (po.supplier_name) entry.suppliers.add(po.supplier_name);

        entry.lots.push({
          po_id: po.po_id,
          po_code: po.po_code,
          po_number: po.po_number,
          po_date: po.po_date,
          months_since_po: po.months_since_po,
          status: po.status,
          supplier_name: po.supplier_name,
          quantity: line.quantity,
          unit_cost: line.unit_cost,
          claim_count: line.claim_count,
          repair_count: line.repair_count,
          claim_rate_pct: line.claim_rate_pct,
          issue_rate_pct: line.issue_rate_pct,
          damage_claim: line.damage_claim,
          small_lot: line.quantity < 10,
          quality_grade: line.quality_grade,
          top_symptoms: line.top_symptoms,
        });

        for (const sym of line.top_symptoms) {
          entry.symptomMap.set(sym.symptom, (entry.symptomMap.get(sym.symptom) ?? 0) + sym.count);
        }
      }
    }

    const groups: ProductQualityGroup[] = [];
    for (const entry of map.values()) {
      const lotsChrono = [...entry.lots].sort((a, b) =>
        (a.po_date ?? "").localeCompare(b.po_date ?? "") || a.po_id - b.po_id
      );
      const lotsNewest = [...lotsChrono].reverse();

      const totalQty = entry.lots.reduce((s, l) => s + l.quantity, 0);
      const claimCount = entry.lots.reduce((s, l) => s + l.claim_count, 0);
      const repairCount = entry.lots.reduce((s, l) => s + l.repair_count, 0);
      const damageClaim = entry.lots.reduce((s, l) => s + l.damage_claim, 0);
      const claimRate = totalQty > 0 ? Math.round((claimCount * 10000) / totalQty) / 100 : 0;
      const issueRate =
        totalQty > 0 ? Math.round(((claimCount + repairCount) * 10000) / totalQty) / 100 : 0;
      const worstLotRate = entry.lots.reduce((m, l) => Math.max(m, l.claim_rate_pct), 0);
      const problemLotCount = entry.lots.filter(
        (l) => l.quality_grade === "critical" || l.quality_grade === "warning"
      ).length;

      // Compute simple trend comparing matured recent half vs earlier half (lots aged >= 1 month)
      const matured = lotsChrono.filter((l) => l.months_since_po == null || l.months_since_po >= 1);
      let trend: ProductQualityGroup["trend"] = null;
      if (matured.length >= 2) {
        const mid = Math.floor(matured.length / 2);
        const early = matured.slice(0, mid);
        const recent = matured.slice(mid);
        const earlyQty = early.reduce((s, l) => s + l.quantity, 0);
        const recentQty = recent.reduce((s, l) => s + l.quantity, 0);
        const earlyRate =
          earlyQty > 0 ? (early.reduce((s, l) => s + l.claim_count, 0) * 100) / earlyQty : 0;
        const recentRate =
          recentQty > 0 ? (recent.reduce((s, l) => s + l.claim_count, 0) * 100) / recentQty : 0;
        const diff = recentRate - earlyRate;
        if (Math.abs(diff) < 1) trend = "stable";
        else if (diff <= -1) trend = "improving";
        else trend = "worsening";
      }

      const topSymptoms: PoSymptomCount[] = [...entry.symptomMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([symptom, count]) => ({ symptom, count }));

      groups.push({
        sku: entry.sku,
        merged_skus: [...entry.merged_skus],
        product_name: entry.product_name,
        suppliers: [...entry.suppliers],
        lots: lotsNewest,
        lotsChrono,
        total_quantity: totalQty,
        claim_count: claimCount,
        repair_count: repairCount,
        claim_rate_pct: claimRate,
        issue_rate_pct: issueRate,
        damage_claim: damageClaim,
        quality_grade: computeQualityGrade(claimCount, claimRate),
        worst_lot_rate: worstLotRate,
        problem_lot_count: problemLotCount,
        latest_po_date: lotsNewest[0]?.po_date ?? null,
        top_symptoms: topSymptoms,
        trend,
      });
    }

    return groups;
  }, [data, supplier, sku, hideSmallLots, search]);

  const visibleProducts = useMemo(() => {
    const filtered = baseProducts.filter((p) => {
      if (gradeFilter === "all") return true;
      if (gradeFilter === "problem") {
        return (
          p.quality_grade === "critical" ||
          p.quality_grade === "warning" ||
          p.problem_lot_count > 0
        );
      }
      return p.quality_grade === gradeFilter;
    });

    filtered.sort((a, b) => {
      if (sortBy === "rate_desc") {
        return (
          b.claim_rate_pct - a.claim_rate_pct ||
          b.claim_count - a.claim_count ||
          b.total_quantity - a.total_quantity
        );
      }
      if (sortBy === "date_desc") {
        return (
          (b.latest_po_date ?? "").localeCompare(a.latest_po_date ?? "") ||
          b.claim_count - a.claim_count
        );
      }
      if (sortBy === "qty_desc") {
        return b.total_quantity - a.total_quantity || b.claim_count - a.claim_count;
      }
      if (sortBy === "lots_desc") {
        return b.lots.length - a.lots.length || b.claim_count - a.claim_count;
      }
      // claims_desc (default for product view — puts high-impact models with most claims on top!)
      return (
        b.claim_count - a.claim_count ||
        b.claim_rate_pct - a.claim_rate_pct ||
        b.total_quantity - a.total_quantity
      );
    });

    return filtered;
  }, [baseProducts, gradeFilter, sortBy]);

  // ---------- PO-GROUPED DATA (รายใบ PO) ----------
  const basePoRows = useMemo(() => {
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
              (l.merged_skus ?? []).some((a) => a.toLowerCase().includes(q)) ||
              l.product_name.toLowerCase().includes(q)
          );
          if (!hitPo && !hitLine) return false;
        }
        return true;
      });
  }, [data, sku, supplier, hideSmallLots, search]);

  const visiblePoRows = useMemo(() => {
    const filtered = basePoRows.filter(({ metrics }) => {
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
      return (
        b.metrics.claim_rate_pct - a.metrics.claim_rate_pct ||
        b.metrics.claim_count - a.metrics.claim_count ||
        (b.po.po_date ?? "").localeCompare(a.po.po_date ?? "")
      );
    });

    return filtered;
  }, [basePoRows, gradeFilter, sortBy]);

  // ---------- SUMMARY KPIS (adapts to current viewMode) ----------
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
    let totalLots = 0;
    let problemUnits = 0;

    if (viewMode === "product") {
      for (const p of baseProducts) {
        counts[p.quality_grade] += 1;
        totalQty += p.total_quantity;
        totalClaims += p.claim_count;
        totalRepairs += p.repair_count;
        totalLots += p.lots.length;
        if (
          p.quality_grade === "critical" ||
          p.quality_grade === "warning" ||
          p.problem_lot_count > 0
        ) {
          problemUnits += 1;
        }
      }
      return {
        itemCount: baseProducts.length,
        totalLots,
        totalQty,
        totalClaims,
        totalRepairs,
        avgClaimRate: totalQty > 0 ? (totalClaims * 100) / totalQty : 0,
        problemCount: problemUnits,
        healthyCount: counts.good + counts.none,
        counts,
      };
    }

    for (const { metrics } of basePoRows) {
      counts[metrics.quality_grade] += 1;
      totalQty += metrics.quantity;
      totalClaims += metrics.claim_count;
      totalRepairs += metrics.repair_count;
    }
    return {
      itemCount: basePoRows.length,
      totalLots: basePoRows.length,
      totalQty,
      totalClaims,
      totalRepairs,
      avgClaimRate: totalQty > 0 ? (totalClaims * 100) / totalQty : 0,
      problemCount: counts.critical + counts.warning,
      healthyCount: counts.good + counts.none,
      counts,
    };
  }, [viewMode, baseProducts, basePoRows]);

  // Top-level trend chart in PO mode when SKU or Supplier selected
  const poModeTrendPoints: LotTrendPoint[] = useMemo(() => {
    if (viewMode !== "po" || (!sku && !supplier)) return [];
    const chronological = [...basePoRows]
      .filter(({ po }) => Boolean(po.po_date))
      .sort((a, b) => (a.po.po_date ?? "").localeCompare(b.po.po_date ?? ""))
      .slice(-20);
    return chronological.map(({ po, metrics }) => ({
      po_id: po.po_id,
      po_code: po.po_code,
      po_date: po.po_date ?? "",
      label: fmtChartLabel(po.po_date, po.po_code),
      quantity: metrics.quantity,
      claim_count: metrics.claim_count,
      repair_count: metrics.repair_count,
      claim_rate_pct: metrics.claim_rate_pct,
      quality_grade: metrics.quality_grade,
    }));
  }, [viewMode, basePoRows, sku, supplier]);

  const toggleProductExpand = (skuKey: string) => {
    setExpandedSkus((prev) => {
      const next = new Set(prev);
      if (next.has(skuKey)) next.delete(skuKey);
      else next.add(skuKey);
      return next;
    });
  };

  const togglePoExpand = (poId: number) => {
    setExpandedPoIds((prev) => {
      const next = new Set(prev);
      if (next.has(poId)) next.delete(poId);
      else next.add(poId);
      return next;
    });
  };

  const selectedSkuInfo = useMemo(
    () => (sku && data ? data.skus.find((s) => s.sku === sku) : null),
    [sku, data]
  );

  const hasActiveFilters =
    Boolean(supplier) ||
    Boolean(sku) ||
    Boolean(search.trim()) ||
    gradeFilter !== "all" ||
    year !== CURRENT_YEAR;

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
                แยกดูตามรายสินค้าเพื่อเปรียบเทียบคุณภาพแต่ละล็อต PO หรือสลับดูตามใบ PO ได้ทันที
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/factory-recovery"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100"
            >
              ยอดเคลมโรงงาน
            </Link>
            {/* View Mode Segmented Control */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setViewMode("product");
                  if (sortBy === "date_desc") setSortBy("claims_desc");
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                  viewMode === "product"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                แยกตามสินค้า
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode("po");
                  if (sortBy === "lots_desc") setSortBy("rate_desc");
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                  viewMode === "po"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                แยกตามใบ PO
              </button>
            </div>

            <Button
              size="sm"
              variant="outline"
              disabled={syncing}
              onClick={handleSyncPos}
              className="gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "กำลังซิงก์..." : "ซิงก์ PO"}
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
                <span>{viewMode === "product" ? "จำนวนรุ่นสินค้า" : "จำนวนล็อต PO"}</span>
                <Package className="h-4 w-4 text-slate-400" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {loading ? "…" : fmtNum(summary.itemCount)}
                <span className="ml-1 text-sm font-normal text-slate-500">
                  {viewMode === "product" ? "รุ่น" : "ใบ"}
                </span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {viewMode === "product"
                  ? `${fmtNum(summary.totalLots)} ล็อต · รวม ${fmtNum(summary.totalQty)} ชิ้น`
                  : `นำเข้ารวม ${fmtNum(summary.totalQty)} ชิ้น`}
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>
                  Claim Rate เฉลี่ย ({year === "all" ? "ทุกปี" : `ปี ${year}`})
                </span>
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
                <span>
                  {viewMode === "product" ? "สินค้าที่มีล็อตปัญหา (≥5%)" : "ล็อตมีปัญหา (≥ 5%)"}
                </span>
                <AlertTriangle className="h-4 w-4 text-red-500" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-red-700">
                {loading ? "…" : fmtNum(summary.problemCount)}
                <span className="ml-1 text-sm font-normal text-red-600">
                  {viewMode === "product" ? "รุ่น" : "ใบ"}
                </span>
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
                <span>
                  {viewMode === "product" ? "สินค้าคุณภาพดี (< 2%)" : "ล็อตคุณภาพดี (< 2%)"}
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-emerald-700">
                {loading ? "…" : fmtNum(summary.healthyCount)}
                <span className="ml-1 text-sm font-normal text-emerald-600">
                  {viewMode === "product" ? "รุ่น" : "ใบ"}
                </span>
              </p>
              <p className="mt-1 text-xs text-emerald-700/80">
                ปกติ 0%: {summary.counts.none} · ดี &lt;2%: {summary.counts.good}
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
                  placeholder="ค้นหาชื่อรุ่น, SKU, เลข PO, โรงงาน..."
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
                  onChange={(e) => {
                    setSku(e.target.value);
                    if (e.target.value && viewMode === "product") {
                      setExpandedSkus(new Set([e.target.value]));
                    }
                  }}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-800 focus:border-slate-400 focus:outline-none"
                >
                  <option value="">ทุกรุ่นสินค้า / SKU ({data?.skus.length ?? 0})</option>
                  {data?.skus.map((s) => (
                    <option key={s.sku} value={s.sku}>
                      {s.sku} — {s.product_name.slice(0, 32)} ({s.po_count} ล็อต)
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
                  <option value={CURRENT_YEAR}>ปีนี้ ({CURRENT_YEAR})</option>
                  {CURRENT_YEAR !== "2026" && <option value="2026">2026</option>}
                  <option value="2025">2025</option>
                  <option value="2024">2024</option>
                  <option value="all">ทุกปี</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortKey)}
                  className="h-9 flex-1 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-800 focus:border-slate-400 focus:outline-none"
                >
                  <option value="claims_desc">เรียง: เคลมมากสุด</option>
                  <option value="rate_desc">เรียง: Claim Rate สูง→ต่ำ</option>
                  <option value="qty_desc">เรียง: นำเข้ามากสุด</option>
                  {viewMode === "product" && <option value="lots_desc">เรียง: จำนวนล็อตมากสุด</option>}
                  <option value="date_desc">เรียง: ล็อตล่าสุด</option>
                </select>
              </div>
            </div>

            {/* Quality Grade Pills + Checkboxes */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "all", label: `ทั้งหมด (${summary.itemCount})` },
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
                      setYear(CURRENT_YEAR);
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

        {/* ========== VIEW 1: GROUPED BY PRODUCT (รายสินค้า) ========== */}
        {viewMode === "product" && (
          <>
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : visibleProducts.length === 0 ? (
              <Card className="border-slate-200 bg-white">
                <CardContent className="py-12 text-center text-sm text-slate-500">
                  ไม่พบสินค้าที่ตรงกับเงื่อนไขที่เลือก
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
                  <span>แสดง {fmtNum(visibleProducts.length)} รุ่นสินค้า</span>
                  <span>
                    แถบล็อตเรียงจากเก่า → ใหม่ · คลิกการ์ดสินค้าเพื่อกางดูกราฟและตารางทุก PO ของรุ่นนั้น
                  </span>
                </div>

                {visibleProducts.map((product) => {
                  const grade = GRADE_META[product.quality_grade];
                  const isExpanded = expandedSkus.has(product.sku);
                  const barWidth = Math.min(
                    100,
                    Math.max(product.claim_rate_pct > 0 ? 3 : 0, product.claim_rate_pct * 4)
                  );
                  const chartPoints: LotTrendPoint[] = product.lotsChrono
                    .slice(-18)
                    .map((l) => ({
                      po_id: l.po_id,
                      po_code: l.po_code,
                      po_date: l.po_date ?? "",
                      label: fmtChartLabel(l.po_date, l.po_code),
                      quantity: l.quantity,
                      claim_count: l.claim_count,
                      repair_count: l.repair_count,
                      claim_rate_pct: l.claim_rate_pct,
                      quality_grade: l.quality_grade,
                    }));

                  return (
                    <div
                      key={product.sku}
                      className={`overflow-hidden rounded-xl border bg-white transition ${
                        isExpanded
                          ? "border-slate-400 shadow-sm"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {/* Product Summary Header */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => toggleProductExpand(product.sku)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleProductExpand(product.sku);
                          }
                        }}
                        className="flex cursor-pointer flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between"
                      >
                        {/* Left: Product Name, SKU, Trend, Mini Lot Strip */}
                        <div className="min-w-0 flex-1 space-y-2">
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

                            <span className="text-sm font-bold text-slate-900">
                              {product.product_name}
                            </span>

                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-medium text-slate-700">
                              {product.sku}
                            </span>

                            {product.merged_skus.length > 0 && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-indigo-700">
                                รวม {product.merged_skus.join(", ")}
                              </span>
                            )}

                            <span className="text-xs text-slate-500">
                              · {product.lots.length} ล็อต
                            </span>

                            {product.problem_lot_count > 0 && (
                              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
                                มีล็อตปัญหา {product.problem_lot_count} ล็อต
                              </span>
                            )}

                            {product.trend === "improving" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                <TrendingDown className="h-3 w-3" />
                                ล็อตหลังดีขึ้น
                              </span>
                            )}
                            {product.trend === "worsening" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                                <TrendingUp className="h-3 w-3" />
                                ล็อตหลังแย่ลง
                              </span>
                            )}
                          </div>

                          <div className="pl-6 text-xs text-slate-500">
                            {product.suppliers.slice(0, 2).join(" · ")}
                            {product.suppliers.length > 2 &&
                              ` (+${product.suppliers.length - 2} โรงงาน)`}
                          </div>

                          {/* Mini Lot-by-Lot Strip (chronological oldest -> newest) */}
                          <div className="flex flex-wrap items-center gap-1.5 pl-6">
                            <span className="text-[11px] text-slate-400">ล็อต PO:</span>
                            {product.lotsChrono.slice(-8).map((lot) => {
                              const lg = GRADE_META[lot.quality_grade];
                              return (
                                <span
                                  key={lot.po_id}
                                  title={`${lot.po_code} (${fmtThaiDate(lot.po_date)}) · นำเข้า ${fmtNum(lot.quantity)} · เคลม ${lot.claim_count} (${lot.claim_rate_pct.toFixed(2)}%)`}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${lg.pillBg}`}
                                >
                                  <span className="opacity-75">
                                    {fmtShortMonth(lot.po_date)}
                                  </span>
                                  <span className="font-semibold tabular-nums">
                                    {lot.claim_rate_pct.toFixed(1)}%
                                  </span>
                                </span>
                              );
                            })}
                            {product.lotsChrono.length > 8 && (
                              <span className="text-[11px] text-slate-400">
                                (แสดง 8 ล็อตล่าสุดจาก {product.lotsChrono.length})
                              </span>
                            )}
                          </div>

                          {product.top_symptoms.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pl-6">
                              <span className="text-[11px] text-slate-400">อาการหลัก:</span>
                              {product.top_symptoms.map((sym) => (
                                <span
                                  key={sym.symptom}
                                  title={sym.symptom}
                                  className="max-w-[230px] truncate rounded bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700"
                                >
                                  {sym.symptom} ({sym.count})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Right: Product Aggregate Metrics */}
                        <div className="flex shrink-0 items-center justify-between gap-5 border-t border-slate-100 pt-3 pl-6 lg:border-t-0 lg:pt-0 lg:pl-0">
                          <div className="grid grid-cols-3 gap-4 text-right">
                            <div>
                              <p className="text-[11px] text-slate-400">นำเข้ารวม</p>
                              <p className="text-sm font-semibold text-slate-900">
                                {fmtNum(product.total_quantity)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-slate-400">เคลม (CLM)</p>
                              <p
                                className={`text-sm font-semibold ${
                                  product.claim_count > 0 ? "text-red-700" : "text-slate-400"
                                }`}
                              >
                                {fmtNum(product.claim_count)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[11px] text-slate-400">ซ่อม (MNT)</p>
                              <p className="text-sm font-medium text-slate-600">
                                {fmtNum(product.repair_count)}
                              </p>
                            </div>
                          </div>

                          <div className="w-36 text-right">
                            <p className={`text-xl font-bold tabular-nums ${grade.text}`}>
                              {product.claim_rate_pct.toFixed(2)}%
                            </p>
                            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${grade.bar}`}
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              ล็อตสูงสุด {product.worst_lot_rate.toFixed(1)}%
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Expanded: Inline Lot-by-Lot Bar Chart + Every PO Table */}
                      {isExpanded && (
                        <div className="space-y-4 border-t border-slate-200 bg-slate-50/70 p-4">
                          {chartPoints.length > 1 && (
                            <PoLotTrendChart
                              compact
                              title={`เปรียบเทียบ Claim Rate ทุก PO ของ ${product.sku} — ${product.product_name}`}
                              subtitle="เรียงจากล็อตเก่า → ล็อตใหม่ เพื่อดูแนวโน้มคุณภาพแต่ละล็อต"
                              points={chartPoints}
                            />
                          )}

                          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                                <tr>
                                  <th className="px-3 py-2">เลข PO</th>
                                  <th className="px-3 py-2">วันที่ PO (อายุล็อต)</th>
                                  <th className="px-3 py-2">โรงงาน</th>
                                  <th className="px-3 py-2 text-right">นำเข้า</th>
                                  <th className="px-3 py-2 text-right">เคลม</th>
                                  <th className="px-3 py-2 text-right">ซ่อม</th>
                                  <th className="px-3 py-2 text-right">Claim Rate</th>
                                  <th className="px-3 py-2">อาการเสียหลักในล็อต</th>
                                  <th className="px-3 py-2 text-right">เคส</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {product.lots.map((lot) => {
                                  const lg = GRADE_META[lot.quality_grade];
                                  const caseKey = `${lot.po_id}::${product.sku}`;
                                  const isCasesOpen = openCaseKeys.has(caseKey);
                                  const loadedCases = casesByKey[caseKey];
                                  const totalCases = lot.claim_count + lot.repair_count;

                                  return (
                                    <Fragment key={lot.po_id}>
                                      <tr className="hover:bg-slate-50/80">
                                        <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                                          {lot.po_code}
                                          {lot.status === "Partial Transfer" && (
                                            <span className="ml-1.5 rounded bg-sky-50 px-1 py-0.5 font-sans text-[10px] font-normal text-sky-700">
                                              บางส่วน
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                                          {fmtThaiDate(lot.po_date)}
                                          {lot.months_since_po != null && (
                                            <span className="ml-1.5 text-[11px] text-slate-400">
                                              ({fmtAge(lot.months_since_po)})
                                            </span>
                                          )}
                                        </td>
                                        <td className="max-w-[200px] truncate px-3 py-2 text-slate-600" title={lot.supplier_name}>
                                          {lot.supplier_name || "—"}
                                        </td>
                                        <td className="px-3 py-2 text-right font-medium text-slate-900">
                                          {fmtNum(lot.quantity)}
                                        </td>
                                        <td className="px-3 py-2 text-right font-semibold text-red-700">
                                          {fmtNum(lot.claim_count)}
                                        </td>
                                        <td className="px-3 py-2 text-right text-slate-600">
                                          {fmtNum(lot.repair_count)}
                                        </td>
                                        <td className="px-3 py-2 text-right whitespace-nowrap">
                                          <span
                                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${lg.badge}`}
                                          >
                                            <span className={`h-1.5 w-1.5 rounded-full ${lg.dot}`} />
                                            {lot.claim_rate_pct.toFixed(2)}%
                                          </span>
                                        </td>
                                        <td className="max-w-[260px] px-3 py-2 text-slate-600">
                                          {lot.top_symptoms.length > 0
                                            ? lot.top_symptoms
                                                .map((s) => `${s.symptom} (${s.count})`)
                                                .join(", ")
                                            : "—"}
                                        </td>
                                        <td className="px-3 py-2 text-right whitespace-nowrap">
                                          {totalCases > 0 ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                toggleCasesDrawer(lot.po_id, product.sku)
                                              }
                                              className="font-medium text-blue-600 hover:underline"
                                            >
                                              {isCasesOpen ? "ซ่อนเคส" : `ดูเคส (${totalCases})`}
                                            </button>
                                          ) : (
                                            <span className="text-slate-300">—</span>
                                          )}
                                        </td>
                                      </tr>
                                      {isCasesOpen && (
                                        <tr className="bg-slate-50/80">
                                          <td colSpan={9} className="px-4 py-3">
                                            {casesLoadingKey === caseKey || !loadedCases ? (
                                              <p className="text-xs text-slate-500">
                                                กำลังโหลดรายชื่อเคส...
                                              </p>
                                            ) : loadedCases.length === 0 ? (
                                              <p className="text-xs text-slate-500">ไม่พบเคส</p>
                                            ) : (
                                              <div className="max-h-60 overflow-y-auto rounded-md border border-slate-200 bg-white">
                                                <table className="w-full text-left text-[11px]">
                                                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                                                    <tr>
                                                      <th className="px-2.5 py-1.5">เลขเคส</th>
                                                      <th className="px-2.5 py-1.5">ประเภท</th>
                                                      <th className="px-2.5 py-1.5">Serial</th>
                                                      <th className="px-2.5 py-1.5">วันที่เปิดเคส</th>
                                                      <th className="px-2.5 py-1.5">เริ่มประกัน</th>
                                                      <th className="px-2.5 py-1.5">อาการเสีย</th>
                                                    </tr>
                                                  </thead>
                                                  <tbody className="divide-y divide-slate-100">
                                                    {loadedCases.map((c) => (
                                                      <tr key={c.task_id}>
                                                        <td className="px-2.5 py-1 font-mono font-medium text-slate-900">
                                                          <span>{c.task_number}</span>
                                                          {(c.repeat_count ?? 1) > 1 && (
                                                            <span
                                                              title={`เคสเดิมของเครื่องนี้: ${(c.related_task_numbers ?? []).join(", ")}`}
                                                              className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 font-sans text-[10px] font-semibold text-amber-800"
                                                            >
                                                              ซ้ำ {c.repeat_count}×
                                                            </span>
                                                          )}
                                                        </td>
                                                        <td className="px-2.5 py-1">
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
                                                        <td className="px-2.5 py-1 font-mono text-slate-500">
                                                          {c.product_serial || "—"}
                                                        </td>
                                                        <td className="px-2.5 py-1 text-slate-600">
                                                          {c.opened_on || "—"}
                                                        </td>
                                                        <td className="px-2.5 py-1 text-slate-600">
                                                          {c.warranty_start_date || "—"}
                                                        </td>
                                                        <td className="px-2.5 py-1 text-slate-700">
                                                          {c.issue_group || c.issue_description || "—"}
                                                        </td>
                                                      </tr>
                                                    ))}
                                                  </tbody>
                                                </table>
                                              </div>
                                            )}
                                          </td>
                                        </tr>
                                      )}
                                    </Fragment>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ========== VIEW 2: GROUPED BY PO (รายใบ PO) ========== */}
        {viewMode === "po" && (
          <>
            {(sku || supplier) && poModeTrendPoints.length > 0 && (
              <PoLotTrendChart
                title={
                  sku
                    ? `เปรียบเทียบคุณภาพแต่ละล็อต PO ของรุ่น ${sku}${selectedSkuInfo ? ` — ${selectedSkuInfo.product_name}` : ""}`
                    : `แนวโน้ม Claim Rate แต่ละล็อต PO ของ ${supplier}`
                }
                subtitle="เรียงตามเวลา (เก่า → ใหม่) · คลิกที่แท่งกราฟเพื่อกางดูรายละเอียด PO นั้น"
                points={poModeTrendPoints}
                onSelectPo={(poId) => {
                  setExpandedPoIds((prev) => new Set(prev).add(poId));
                  document
                    .getElementById(`po-card-${poId}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
              />
            )}

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : visiblePoRows.length === 0 ? (
              <Card className="border-slate-200 bg-white">
                <CardContent className="py-12 text-center text-sm text-slate-500">
                  ไม่พบใบสั่งซื้อ (PO) ที่ตรงกับเงื่อนไขที่เลือก
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1 text-xs text-slate-500">
                  <span>แสดง {fmtNum(visiblePoRows.length)} ใบสั่งซื้อ</span>
                  <span>คลิกแต่ละใบเพื่อดูรายละเอียดราย SKU และรายชื่อเคสเคลม</span>
                </div>

                {visiblePoRows.map(({ po, metrics }) => {
                  const grade = GRADE_META[metrics.quality_grade];
                  const isExpanded = expandedPoIds.has(po.po_id);
                  const caseKey = `${po.po_id}::${sku}`;
                  const isCasesOpen = openCaseKeys.has(caseKey);
                  const loadedCases = casesByKey[caseKey];
                  const barWidth = Math.min(
                    100,
                    Math.max(metrics.claim_rate_pct > 0 ? 3 : 0, metrics.claim_rate_pct * 4)
                  );

                  return (
                    <div
                      key={po.po_id}
                      id={`po-card-${po.po_id}`}
                      className={`overflow-hidden rounded-xl border bg-white transition ${
                        isExpanded
                          ? "border-slate-400 shadow-sm"
                          : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => togglePoExpand(po.po_id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            togglePoExpand(po.po_id);
                          }
                        }}
                        className="flex cursor-pointer flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between"
                      >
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
                            {po.reference &&
                              po.reference !== "-" &&
                              po.po_number &&
                              po.po_code !== po.po_number && (
                                <span className="font-mono text-xs text-slate-400">
                                  ({po.po_number})
                                </span>
                              )}
                            <span className="text-xs text-slate-500">
                              · {fmtThaiDate(po.po_date)}
                            </span>
                            {po.months_since_po != null && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                                ผ่านมา {fmtAge(po.months_since_po)}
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

                          <div className="flex flex-wrap items-center gap-1.5 pl-6">
                            {metrics.lines.slice(0, 5).map((line) => (
                              <button
                                key={line.sku}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSku(line.sku);
                                  setViewMode("product");
                                  setExpandedSkus(new Set([line.sku]));
                                }}
                                title="คลิกเพื่อดูทุก PO ของสินค้ารุ่นนี้"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 transition hover:border-blue-300 hover:bg-blue-50"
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
                            <span className={`text-xl font-bold tabular-nums ${grade.text}`}>
                              {metrics.claim_rate_pct.toFixed(2)}%
                            </span>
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

                      {isExpanded && (
                        <div className="space-y-4 border-t border-slate-200 bg-slate-50/70 p-4">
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
                                          onClick={() => {
                                            setSku(line.sku);
                                            setViewMode("product");
                                            setExpandedSkus(new Set([line.sku]));
                                          }}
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
                                        {line.damage_claim > 0
                                          ? `฿${fmtMoney(line.damage_claim)}`
                                          : "—"}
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

                          {metrics.claim_count + metrics.repair_count > 0 && (
                            <div>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={casesLoadingKey === caseKey}
                                onClick={() => toggleCasesDrawer(po.po_id, sku || undefined)}
                                className="bg-white text-xs"
                              >
                                {casesLoadingKey === caseKey
                                  ? "กำลังโหลดรายชื่อเคส..."
                                  : isCasesOpen
                                    ? "ซ่อนรายชื่อเคส"
                                    : `ดูรายชื่อเคสในล็อตนี้ (${fmtNum(metrics.claim_count)} เคลม · ${fmtNum(metrics.repair_count)} ซ่อม)`}
                              </Button>

                              {isCasesOpen && loadedCases && (
                                <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white">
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
                                            <span>{c.task_number}</span>
                                            {(c.repeat_count ?? 1) > 1 && (
                                              <span
                                                title={`เคสเดิมของเครื่องนี้: ${(c.related_task_numbers ?? []).join(", ")}`}
                                                className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 font-sans text-[10px] font-semibold text-amber-800"
                                              >
                                                ซ้ำ {c.repeat_count}×
                                              </span>
                                            )}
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
          </>
        )}
      </main>
    </div>
  );
}
