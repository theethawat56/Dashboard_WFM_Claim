import { getDb } from "../db";
import { ensureNewColumns } from "../migrate";
import { SQL_NOT_VOIDED } from "../taskStatus";
import { sqlInWarranty } from "../warrantyBuffer";
import { groupByPhysicalUnit } from "../unitDedup";
import {
  computeQualityGrade,
  type PoQualityCaseRow,
  type PoQualityLine,
  type PoQualityResponse,
  type PoQualityRow,
  type PoSymptomCount,
  type QualityGrade,
} from "@/types/poQuality";

/** Explicit product-level SKU merges requested for lot-quality grouping. */
const PO_QUALITY_SKU_MERGE: Record<string, string> = {
  ATB92116: "ATB092116",
  CTB092116: "ATB092116",
};

function mergePoQualitySku(raw: string): string {
  const trimmed = raw.trim();
  return PO_QUALITY_SKU_MERGE[trimmed.toUpperCase()] ?? trimmed;
}

function poQualitySkuGroup(sku: string): string[] {
  const target = mergePoQualitySku(sku);
  const out = new Set<string>([sku.trim(), target]);
  for (const [alias, canon] of Object.entries(PO_QUALITY_SKU_MERGE)) {
    if (canon.toUpperCase() === target.toUpperCase()) out.add(alias);
  }
  return [...out].filter(Boolean);
}

export { computeQualityGrade };
export type {
  PoQualityCaseRow,
  PoQualityLine,
  PoQualityResponse,
  PoQualityRow,
  PoSymptomCount,
  QualityGrade,
};

function cleanSymptomLabel(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim();
  if (!s || /^[-–—.·,/\\]+$/.test(s)) return "";
  if (s.length <= 42) return s;
  return `${s.slice(0, 40).trim()}…`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function monthsSince(ymd: string | null, todayYmd: string): number | null {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return null;
  const a = new Date(`${ymd.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${todayYmd}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  const days = Math.max(0, Math.floor((b - a) / 86_400_000));
  return Math.round((days / 30.4375) * 10) / 10;
}

function bangkokToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function getPoQualityData(opts: {
  warrantyOnly?: boolean;
  year?: string;
} = {}): Promise<PoQualityResponse> {
  await ensureNewColumns();
  const db = getDb();
  const warrantyOnly = opts.warrantyOnly !== false;
  const year = opts.year && /^\d{4}$/.test(opts.year) ? opts.year : undefined;
  const today = bangkokToday();

  const poWhere = [
    "p.is_foreign = 1",
    "p.is_foc = 0",
    "p.status IN ('Success', 'Partial Transfer')",
    "l.sku IS NOT NULL AND TRIM(l.sku) != ''",
    "UPPER(TRIM(l.sku)) NOT LIKE 'SER%'",
  ];
  const poArgs: string[] = [];
  if (year) {
    poWhere.push("substr(p.po_date, 1, 4) = ?");
    poArgs.push(year);
  }

  const matchWhere = [
    "m.match_tier != 'gray'",
    "m.po_id IS NOT NULL",
    SQL_NOT_VOIDED,
    "(m.task_type = 'claim' OR m.task_type = 'repair')",
  ];
  if (warrantyOnly) {
    matchWhere.push(sqlInWarranty());
  }

  const [linesRes, matchTasksRes, syncRes] = await Promise.all([
    db.execute({
      sql: `
        SELECT
          p.id AS po_id,
          COALESCE(NULLIF(NULLIF(TRIM(p.reference), ''), '-'), p.po_number) AS po_code,
          p.po_number,
          COALESCE(p.reference, '') AS reference,
          substr(p.po_date, 1, 10) AS po_date,
          COALESCE(p.status, '') AS status,
          COALESCE(p.payment_status, '') AS payment_status,
          TRIM(COALESCE(p.supplier_name, '')) AS supplier_name,
          TRIM(l.sku) AS sku,
          MAX(TRIM(COALESCE(l.product_name, ''))) AS product_name,
          SUM(l.quantity) AS quantity,
          CASE
            WHEN SUM(l.quantity) > 0
            THEN SUM(l.quantity * COALESCE(l.unit_cost, 0)) * 1.0 / SUM(l.quantity)
            ELSE MAX(COALESCE(l.unit_cost, 0))
          END AS unit_cost
        FROM purchase_orders p
        JOIN purchase_order_lines l ON l.po_id = p.id
        WHERE ${poWhere.join(" AND ")}
        GROUP BY p.id, TRIM(l.sku)
        ORDER BY p.po_date DESC, p.id DESC, TRIM(l.sku)
      `,
      args: poArgs,
    }),
    db.execute(`
      SELECT
        m.task_id,
        m.task_number,
        m.po_id,
        TRIM(m.sku) AS sku,
        m.task_type,
        COALESCE(m.unit_cost, 0) AS unit_cost,
        t.timestamp AS ts,
        TRIM(COALESCE(td.warranty_id, '')) AS warranty_id,
        TRIM(COALESCE(td.customer_guid, '')) AS customer_guid,
        TRIM(COALESCE(td.warranty_serial, '')) AS warranty_serial,
        TRIM(COALESCE(td.product_serial, '')) AS product_serial,
        TRIM(COALESCE(td.issue_group, '')) AS issue_group,
        TRIM(COALESCE(td.issue_description, '')) AS issue_description
      FROM po_case_matches m
      JOIN tasks t ON t.id = m.task_id
      LEFT JOIN task_details td ON td.task_id = m.task_id
      WHERE ${matchWhere.join(" AND ")}
    `),
    db.execute(
      `SELECT finished_at FROM sync_log WHERE sync_type = 'purchase_orders' ORDER BY id DESC LIMIT 1`
    ),
  ]);

  // Deduplicate matched cases to unique physical units (1 machine = counted once; claim takes priority over repair)
  const rawMatches = (matchTasksRes.rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.task_id ?? ""),
    taskNumber: String(r.task_number ?? ""),
    poId: Number(r.po_id),
    sku: mergePoQualitySku(String(r.sku ?? "")),
    taskType: String(r.task_type ?? ""),
    unitCost: Number(r.unit_cost ?? 0),
    ts: Number(r.ts ?? 0),
    warrantyId: String(r.warranty_id ?? "") || null,
    customerGuid: String(r.customer_guid ?? "") || null,
    warrantySerial: String(r.warranty_serial ?? "") || null,
    productSerial: String(r.product_serial ?? "") || null,
    issueGroup: String(r.issue_group ?? ""),
    issueDescription: String(r.issue_description ?? ""),
  }));

  const uniqueMatches = groupByPhysicalUnit(rawMatches).map((group) => {
    group.sort((a, b) => {
      const aClaim = a.taskType === "claim" ? 1 : 0;
      const bClaim = b.taskType === "claim" ? 1 : 0;
      if (aClaim !== bClaim) return bClaim - aClaim;
      return b.ts - a.ts || b.taskNumber.localeCompare(a.taskNumber);
    });
    return group[0];
  });

  const matchMap = new Map<
    string,
    { claim_count: number; repair_count: number; damage_claim: number }
  >();
  const lineSymptomAgg = new Map<string, Map<string, { count: number; isGroup: number }>>();
  const poSymptomMap = new Map<number, Map<string, { count: number; isGroup: number }>>();

  for (const m of uniqueMatches) {
    const key = `${m.poId}::${m.sku}`;
    const prev = matchMap.get(key) ?? {
      claim_count: 0,
      repair_count: 0,
      damage_claim: 0,
    };
    if (m.taskType === "claim") {
      prev.claim_count += 1;
      prev.damage_claim += m.unitCost;
    } else if (m.taskType === "repair") {
      prev.repair_count += 1;
    }
    matchMap.set(key, prev);

    if (m.taskType === "claim") {
      const isGroup = m.issueGroup ? 1 : 0;
      const symptom = cleanSymptomLabel(m.issueGroup || m.issueDescription);
      if (symptom) {
        let lMap = lineSymptomAgg.get(key);
        if (!lMap) {
          lMap = new Map<string, { count: number; isGroup: number }>();
          lineSymptomAgg.set(key, lMap);
        }
        const prevL = lMap.get(symptom);
        lMap.set(symptom, {
          count: (prevL?.count ?? 0) + 1,
          isGroup: Math.max(prevL?.isGroup ?? 0, isGroup),
        });

        let poMap = poSymptomMap.get(m.poId);
        if (!poMap) {
          poMap = new Map<string, { count: number; isGroup: number }>();
          poSymptomMap.set(m.poId, poMap);
        }
        const prevP = poMap.get(symptom);
        poMap.set(symptom, {
          count: (prevP?.count ?? 0) + 1,
          isGroup: Math.max(prevP?.isGroup ?? 0, isGroup),
        });
      }
    }
  }

  const lineSymptomMap = new Map<string, PoSymptomCount[]>();
  for (const [lineKey, sMap] of lineSymptomAgg.entries()) {
    lineSymptomMap.set(
      lineKey,
      [...sMap.entries()]
        .sort((a, b) => b[1].isGroup - a[1].isGroup || b[1].count - a[1].count)
        .slice(0, 3)
        .map(([symptom, meta]) => ({ symptom, count: meta.count }))
    );
  }

  // Merge PO lines by (po_id, mergedSku) so aliases like ATB92116 + ATB092116 unify cleanly
  const mergedLineMap = new Map<
    string,
    {
      po_id: number;
      po_code: string;
      po_number: string;
      reference: string;
      po_date: string | null;
      status: string;
      payment_status: string;
      supplier_name: string;
      sku: string;
      raw_skus: Set<string>;
      product_name: string;
      quantity: number;
      cost_total: number;
    }
  >();

  for (const raw of linesRes.rows) {
    const r = raw as Record<string, unknown>;
    const poId = Number(r.po_id);
    const rawSku = String(r.sku ?? "").trim();
    const qty = Number(r.quantity ?? 0);
    if (qty <= 0 || !rawSku) continue;
    const sku = mergePoQualitySku(rawSku);
    const key = `${poId}::${sku}`;
    const prodName = String(r.product_name ?? "").trim() || sku;
    const unitCost = Number(r.unit_cost ?? 0);
    const existing = mergedLineMap.get(key);
    if (existing) {
      existing.raw_skus.add(rawSku);
      existing.quantity += qty;
      existing.cost_total += qty * unitCost;
      if (rawSku === sku && prodName !== sku) existing.product_name = prodName;
    } else {
      mergedLineMap.set(key, {
        po_id: poId,
        po_code: String(r.po_code ?? ""),
        po_number: String(r.po_number ?? ""),
        reference: String(r.reference ?? ""),
        po_date: r.po_date != null ? String(r.po_date).slice(0, 10) : null,
        status: String(r.status ?? ""),
        payment_status: String(r.payment_status ?? ""),
        supplier_name: String(r.supplier_name ?? ""),
        sku,
        raw_skus: new Set([rawSku]),
        product_name: prodName,
        quantity: qty,
        cost_total: qty * unitCost,
      });
    }
  }

  const grouped = new Map<
    number,
    {
      po_id: number;
      po_code: string;
      po_number: string;
      reference: string;
      po_date: string | null;
      status: string;
      payment_status: string;
      supplier_name: string;
      lines: PoQualityLine[];
    }
  >();

  for (const item of mergedLineMap.values()) {
    const key = `${item.po_id}::${item.sku}`;
    const m = matchMap.get(key) ?? {
      claim_count: 0,
      repair_count: 0,
      damage_claim: 0,
    };
    const claimRate = round2((m.claim_count * 100) / item.quantity);
    const repairRate = round2((m.repair_count * 100) / item.quantity);
    const issueRate = round2(((m.claim_count + m.repair_count) * 100) / item.quantity);
    const mergedAliases = [...item.raw_skus].filter((s) => s !== item.sku);

    const line: PoQualityLine = {
      sku: item.sku,
      ...(mergedAliases.length > 0 ? { merged_skus: mergedAliases } : {}),
      product_name: item.product_name,
      quantity: item.quantity,
      unit_cost: round2(item.quantity > 0 ? item.cost_total / item.quantity : 0),
      claim_count: m.claim_count,
      repair_count: m.repair_count,
      claim_rate_pct: claimRate,
      repair_rate_pct: repairRate,
      issue_rate_pct: issueRate,
      damage_claim: round2(m.damage_claim),
      quality_grade: computeQualityGrade(m.claim_count, claimRate),
      top_symptoms: lineSymptomMap.get(key) ?? [],
    };

    const existing = grouped.get(item.po_id);
    if (existing) {
      existing.lines.push(line);
    } else {
      grouped.set(item.po_id, {
        po_id: item.po_id,
        po_code: item.po_code,
        po_number: item.po_number,
        reference: item.reference,
        po_date: item.po_date,
        status: item.status,
        payment_status: item.payment_status,
        supplier_name: item.supplier_name,
        lines: [line],
      });
    }
  }

  const supplierAgg = new Map<string, { po_count: number; claim_count: number }>();
  const skuAgg = new Map<
    string,
    { product_name: string; po_count: number; claim_count: number }
  >();

  const pos: PoQualityRow[] = [];
  for (const g of grouped.values()) {
    g.lines.sort(
      (a, b) => b.claim_rate_pct - a.claim_rate_pct || b.claim_count - a.claim_count || b.quantity - a.quantity
    );
    const totalQty = g.lines.reduce((s, l) => s + l.quantity, 0);
    const claimCount = g.lines.reduce((s, l) => s + l.claim_count, 0);
    const repairCount = g.lines.reduce((s, l) => s + l.repair_count, 0);
    const damageClaim = round2(g.lines.reduce((s, l) => s + l.damage_claim, 0));
    const claimRate = totalQty > 0 ? round2((claimCount * 100) / totalQty) : 0;
    const repairRate = totalQty > 0 ? round2((repairCount * 100) / totalQty) : 0;
    const issueRate = totalQty > 0 ? round2(((claimCount + repairCount) * 100) / totalQty) : 0;

    const poSymptoms = poSymptomMap.get(g.po_id);
    const topSymptoms: PoSymptomCount[] = poSymptoms
      ? [...poSymptoms.entries()]
          .sort((a, b) => b[1].isGroup - a[1].isGroup || b[1].count - a[1].count)
          .slice(0, 3)
          .map(([symptom, meta]) => ({ symptom, count: meta.count }))
      : [];

    pos.push({
      po_id: g.po_id,
      po_code: g.po_code,
      po_number: g.po_number,
      reference: g.reference,
      po_date: g.po_date,
      months_since_po: monthsSince(g.po_date, today),
      status: g.status,
      payment_status: g.payment_status,
      supplier_name: g.supplier_name,
      total_quantity: totalQty,
      claim_count: claimCount,
      repair_count: repairCount,
      claim_rate_pct: claimRate,
      repair_rate_pct: repairRate,
      issue_rate_pct: issueRate,
      damage_claim: damageClaim,
      small_lot: totalQty < 10,
      quality_grade: computeQualityGrade(claimCount, claimRate),
      top_symptoms: topSymptoms,
      lines: g.lines,
    });

    if (g.supplier_name) {
      const prev = supplierAgg.get(g.supplier_name) ?? { po_count: 0, claim_count: 0 };
      prev.po_count += 1;
      prev.claim_count += claimCount;
      supplierAgg.set(g.supplier_name, prev);
    }
    for (const line of g.lines) {
      const prev = skuAgg.get(line.sku) ?? {
        product_name: line.product_name,
        po_count: 0,
        claim_count: 0,
      };
      prev.po_count += 1;
      prev.claim_count += line.claim_count;
      if (prev.product_name === line.sku && line.product_name !== line.sku) {
        prev.product_name = line.product_name;
      }
      skuAgg.set(line.sku, prev);
    }
  }

  const suppliers = [...supplierAgg.entries()]
    .map(([name, stats]) => ({ name, ...stats }))
    .sort((a, b) => b.claim_count - a.claim_count || b.po_count - a.po_count || a.name.localeCompare(b.name));

  const skus = [...skuAgg.entries()]
    .map(([sku, stats]) => ({ sku, ...stats }))
    .sort((a, b) => b.claim_count - a.claim_count || b.po_count - a.po_count || a.sku.localeCompare(b.sku));

  const lastSyncedAt =
    (syncRes.rows[0] as { finished_at?: string } | undefined)?.finished_at ?? null;

  return {
    pos,
    suppliers,
    skus,
    last_synced_at: lastSyncedAt,
    warranty_only: warrantyOnly,
  };
}

export async function getPoQualityCases(
  poId: number,
  opts: { sku?: string; warrantyOnly?: boolean } = {}
): Promise<PoQualityCaseRow[]> {
  await ensureNewColumns();
  const db = getDb();
  const warrantyOnly = opts.warrantyOnly !== false;
  const where = [
    "m.po_id = ?",
    "m.match_tier != 'gray'",
    SQL_NOT_VOIDED,
    "(m.task_type = 'claim' OR m.task_type = 'repair')",
  ];
  const args: (string | number)[] = [poId];
  if (opts.sku && opts.sku.trim()) {
    const group = poQualitySkuGroup(opts.sku);
    where.push(`TRIM(m.sku) IN (${group.map(() => "?").join(",")})`);
    args.push(...group);
  }
  if (warrantyOnly) {
    where.push(sqlInWarranty());
  }

  const res = await db.execute({
    sql: `
      SELECT
        m.task_id,
        m.task_number,
        m.task_type,
        TRIM(m.sku) AS sku,
        COALESCE(TRIM(td.product_model), '') AS product_model,
        COALESCE(TRIM(td.product_serial), '') AS product_serial,
        TRIM(COALESCE(td.warranty_id, '')) AS warranty_id,
        TRIM(COALESCE(td.customer_guid, '')) AS customer_guid,
        TRIM(COALESCE(td.warranty_serial, '')) AS warranty_serial,
        t.timestamp AS ts,
        date(datetime(t.timestamp / 1000, 'unixepoch', '+7 hours')) AS opened_on,
        substr(COALESCE(td.warranty_start_date, ''), 1, 10) AS warranty_start_date,
        COALESCE(TRIM(td.issue_group), '') AS issue_group,
        COALESCE(TRIM(td.issue_description), '') AS issue_description,
        m.match_tier,
        m.unit_cost
      FROM po_case_matches m
      JOIN tasks t ON t.id = m.task_id
      LEFT JOIN task_details td ON td.task_id = m.task_id
      WHERE ${where.join(" AND ")}
      ORDER BY
        CASE WHEN m.task_type = 'claim' THEN 0 ELSE 1 END,
        t.timestamp DESC
      LIMIT 600
    `,
    args,
  });

  const rawRows = (res.rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.task_id ?? ""),
    task_id: String(r.task_id ?? ""),
    task_number: String(r.task_number ?? ""),
    taskNumber: String(r.task_number ?? ""),
    task_type: String(r.task_type ?? ""),
    sku: String(r.sku ?? ""),
    product_model: String(r.product_model ?? ""),
    product_serial: String(r.product_serial ?? ""),
    productSerial: String(r.product_serial ?? ""),
    warrantyId: String(r.warranty_id ?? "") || null,
    customerGuid: String(r.customer_guid ?? "") || null,
    warrantySerial: String(r.warranty_serial ?? "") || null,
    ts: Number(r.ts ?? 0),
    opened_on: r.opened_on != null ? String(r.opened_on) : null,
    warranty_start_date:
      r.warranty_start_date && String(r.warranty_start_date).trim()
        ? String(r.warranty_start_date)
        : null,
    issue_group: String(r.issue_group ?? ""),
    issue_description: String(r.issue_description ?? ""),
    match_tier: String(r.match_tier ?? ""),
    unit_cost: r.unit_cost != null ? Number(r.unit_cost) : null,
  }));

  return groupByPhysicalUnit(rawRows)
    .map((group) => {
      group.sort((a, b) => {
        const aClaim = a.task_type === "claim" ? 1 : 0;
        const bClaim = b.task_type === "claim" ? 1 : 0;
        if (aClaim !== bClaim) return bClaim - aClaim;
        return b.ts - a.ts || b.task_number.localeCompare(a.task_number);
      });
      const primary = group[0];
      const related = group
        .filter((x) => x.task_id !== primary.task_id)
        .map((x) => x.task_number)
        .filter(Boolean);
      return {
        task_id: primary.task_id,
        task_number: primary.task_number,
        task_type: primary.task_type,
        sku: primary.sku,
        product_model: primary.product_model,
        product_serial: primary.product_serial,
        opened_on: primary.opened_on,
        warranty_start_date: primary.warranty_start_date,
        issue_group: primary.issue_group,
        issue_description: primary.issue_description,
        match_tier: primary.match_tier,
        unit_cost: primary.unit_cost,
        repeat_count: group.length,
        related_task_numbers: related,
      };
    })
    .sort((a, b) => {
      const aClaim = a.task_type === "claim" ? 0 : 1;
      const bClaim = b.task_type === "claim" ? 0 : 1;
      if (aClaim !== bClaim) return aClaim - bClaim;
      return (b.opened_on ?? "").localeCompare(a.opened_on ?? "") || b.task_number.localeCompare(a.task_number);
    })
    .slice(0, 300);
}
