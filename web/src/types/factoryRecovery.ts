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

export interface StageTimingItem {
  sample: number;
  avg_days: number | null;
  median_days: number | null;
}

export interface RecoveryStageTiming {
  open_to_sent: StageTimingItem;
  sent_to_responded: StageTimingItem;
  responded_to_recovered: StageTimingItem;
}

export interface MonthlyRecoveryTrend {
  month: string; // YYYY-MM
  requested_cases: number;
  recovered_cases: number;
  rejected_cases: number;
  net_flow: number;
  recovered_amount: number;
  recovered_cost_basis: number;
  value_recovery_pct: number | null;
  high_value_mix_pct: number | null;
  approval_rate_pct: number | null;
  avg_days_to_recover: number | null;
  median_days_to_recover: number | null;
  open_over_90d: number;
}

export interface WeeklyRecoverySummary {
  week_start: string; // Monday YYYY-MM-DD
  week_end: string;   // Sunday YYYY-MM-DD
  opened_cases: number;
  opened_value: number;
  sent_cases: number;
  recovered_cases: number;
  recovered_amount: number;
  recovered_cost_basis: number;
  rejected_cases: number;
  net_flow: number;
  value_recovery_pct: number | null;
  avg_days_to_recover: number | null;
  median_days_to_recover: number | null;
  by_type: Record<CompType, { cases: number; amount: number }>;
}

export type RejectionReasonTag =
  | "evidence_missing"
  | "out_of_warranty"
  | "user_error"
  | "disputed_defect"
  | "other";

export interface RejectionReasonBreakdownItem {
  tag: RejectionReasonTag;
  label: string;
  count: number;
  overturned: number;
}

export interface NegotiationPerformanceStats {
  tracked_cases: number;
  returned_cases: number;
  ever_rejected_cases: number;
  overturned_cases: number;
  overturn_rate_pct: number | null;
  upgraded_comp_cases: number;
  negotiation_uplift_amount: number;
  first_pass_rate_pct: number | null;
  avg_rounds: number | null;
  follow_up_total: number;
  followed_up_cases: number;
  avg_days_with_followup: number | null;
  avg_days_without_followup: number | null;
  rejection_reasons: RejectionReasonBreakdownItem[];
}

export interface DataReadinessBucket {
  key: "complete" | "incomplete";
  label: string;
  cases: number;
  recovered_cases: number;
  rejected_cases: number;
  recovery_pct: number;
  avg_days: number | null;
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
  days_open_to_sent: number | null;
  days_sent_to_responded: number | null;
  comp_types: CompType[];
  recovered_amount: number;
  unit_cost: number;
  round_count: number;
  was_returned: boolean;
  was_overturned: boolean;
  initial_offer_amount: number | null;
  uplift_amount: number | null;
  follow_up_count: number;
  last_followed_up_at: string | null;
  requested_comp_type: CompType | null;
  requested_amount: number | null;
  handled_by: string | null;
  rejection_reason: string | null;
  has_complete_data: boolean;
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
  stage_timing: RecoveryStageTiming;
  monthly_trends: MonthlyRecoveryTrend[];
  weekly_trends: WeeklyRecoverySummary[];
  negotiation: NegotiationPerformanceStats;
  data_readiness: DataReadinessBucket[];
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
