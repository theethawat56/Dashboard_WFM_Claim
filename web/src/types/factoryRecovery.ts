import type { CompType } from "./dashboard";

export type RecoveryRange = "all" | "2026" | "90d" | "30d";

export interface CompTypeBreakdownItem {
  comp_type: CompType;
  batch_count: number;
  task_count: number;
  amount: number;
  share_pct: number;
}

export interface RecoveryBatchItem {
  id: number;
  sku: string;
  product_name: string;
  comp_type: CompType;
  amount: number;
  note: string | null;
  created_at: string;
  task_count: number;
  task_numbers: string[];
}

export interface RecoveryModelRow {
  sku: string;
  product_name: string;
  requested_cases: number;
  requested_value: number;
  recovered_cases: number;
  waiting_cases: number;
  rejected_cases: number;
  recovered_amount: number;
  recovery_case_pct: number;
  recovery_value_pct: number;
  by_type: Record<CompType, { cases: number; amount: number }>;
}

export interface WaitingAgingBuckets {
  d0_30: number;
  d31_60: number;
  d61_90: number;
  d90_plus: number;
}

export interface RecoveryTimingStats {
  recovered_sample: number;
  avg_days: number | null;
  median_days: number | null;
  min_days: number | null;
  max_days: number | null;
  sent_sample: number;
  avg_days_from_sent: number | null;
  responded_sample: number;
  avg_days_from_responded: number | null;
  waiting_sample: number;
  avg_waiting_days: number | null;
  median_waiting_days: number | null;
  max_waiting_days: number | null;
  aging: WaitingAgingBuckets;
}

export interface RecoveryCaseTimelineRow {
  task_id: string;
  task_number: string;
  repeat_count: number;
  related_task_numbers: string[];
  factory_id: string;
  factory_name: string;
  sku: string;
  product_name: string;
  status: "recovered" | "proposed" | "waiting" | "rejected";
  opened_on: string | null;
  sent_on: string | null;
  responded_on: string | null;
  recovered_on: string | null;
  days_to_recover: number | null;
  days_waiting: number | null;
  days_from_sent: number | null;
  days_from_responded: number | null;
  comp_types: CompType[];
  recovered_amount: number;
  unit_cost: number;
}

export interface FactoryRecoveryRow {
  factory_id: string;
  factory_name: string;
  requested_cases: number;
  requested_value: number;
  recovered_cases: number;
  waiting_cases: number;
  rejected_cases: number;
  proposed_cases: number;
  recovered_amount: number;
  recovery_case_pct: number;
  recovery_value_pct: number;
  timing: RecoveryTimingStats;
  by_type: Record<CompType, { cases: number; batches: number; amount: number }>;
  models: RecoveryModelRow[];
  batches: RecoveryBatchItem[];
}

export interface FactoryRecoveryResponse {
  range: RecoveryRange;
  as_of_date: string;
  totals: {
    requested_cases: number;
    requested_value: number;
    recovered_cases: number;
    waiting_cases: number;
    rejected_cases: number;
    proposed_cases: number;
    recovered_amount: number;
    recovery_case_pct: number;
    recovery_value_pct: number;
    batch_count: number;
  };
  timing: RecoveryTimingStats;
  by_type: CompTypeBreakdownItem[];
  factories: FactoryRecoveryRow[];
  timeline: RecoveryCaseTimelineRow[];
}

export const COMP_TYPE_META: Record<
  CompType,
  {
    label: string;
    short: string;
    color: string;
    bg: string;
    badge: string;
    bar: string;
  }
> = {
  replacement: {
    label: "เครื่องทดแทน",
    short: "เครื่องใหม่",
    color: "#2563eb",
    bg: "bg-blue-50",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
    bar: "bg-blue-600",
  },
  spare_parts: {
    label: "อะไหล่ทดแทน",
    short: "อะไหล่",
    color: "#059669",
    bg: "bg-emerald-50",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    bar: "bg-emerald-600",
  },
  deduce: {
    label: "หักยอด / ลดหนี้",
    short: "หักยอด",
    color: "#d97706",
    bg: "bg-amber-50",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    bar: "bg-amber-500",
  },
  cost_refund: {
    label: "คืนเงิน / คืนต้นทุน",
    short: "คืนเงิน",
    color: "#7c3aed",
    bg: "bg-violet-50",
    badge: "bg-violet-50 text-violet-700 border-violet-200",
    bar: "bg-violet-600",
  },
};

export const COMP_TYPE_ORDER: CompType[] = [
  "replacement",
  "spare_parts",
  "deduce",
  "cost_refund",
];
