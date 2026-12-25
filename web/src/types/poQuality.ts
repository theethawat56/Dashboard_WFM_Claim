export type QualityGrade = "none" | "good" | "watch" | "warning" | "critical";

export interface PoSymptomCount {
  symptom: string;
  count: number;
}

export interface PoQualityLine {
  sku: string;
  merged_skus?: string[];
  product_name: string;
  quantity: number;
  unit_cost: number;
  claim_count: number;
  repair_count: number;
  claim_rate_pct: number;
  repair_rate_pct: number;
  issue_rate_pct: number;
  damage_claim: number;
  quality_grade: QualityGrade;
  top_symptoms: PoSymptomCount[];
}

export interface PoQualityRow {
  po_id: number;
  po_code: string;
  po_number: string;
  reference: string;
  po_date: string | null;
  months_since_po: number | null;
  status: string;
  payment_status: string;
  supplier_name: string;
  total_quantity: number;
  claim_count: number;
  repair_count: number;
  claim_rate_pct: number;
  repair_rate_pct: number;
  issue_rate_pct: number;
  damage_claim: number;
  small_lot: boolean;
  quality_grade: QualityGrade;
  top_symptoms: PoSymptomCount[];
  lines: PoQualityLine[];
}

export interface PoQualityResponse {
  pos: PoQualityRow[];
  suppliers: { name: string; po_count: number; claim_count: number }[];
  skus: { sku: string; product_name: string; po_count: number; claim_count: number }[];
  last_synced_at: string | null;
  warranty_only: boolean;
}

export interface PoQualityCaseRow {
  task_id: string;
  task_number: string;
  task_type: string;
  sku: string;
  product_model: string;
  product_serial: string;
  opened_on: string | null;
  warranty_start_date: string | null;
  issue_group: string;
  issue_description: string;
  match_tier: string;
  unit_cost: number | null;
  repeat_count?: number;
  related_task_numbers?: string[];
}

export function computeQualityGrade(claimCount: number, claimRatePct: number): QualityGrade {
  if (claimCount <= 0 || claimRatePct <= 0) return "none";
  if (claimRatePct < 2) return "good";
  if (claimRatePct < 5) return "watch";
  if (claimRatePct < 10) return "warning";
  return "critical";
}
