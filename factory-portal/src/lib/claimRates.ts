import { getDb } from "./db";
import { listFactories, resolveFactoryId } from "./factories";
import { groupByPhysicalUnit } from "./unitDedup";

export type ClaimRateCase = {
  taskId: string;
  taskNumber: string;
  openedOn: string | null;
  serial: string;
};

export type ClaimRateLine = {
  sku: string;
  productName: string;
  quantity: number;
  claims: number;
  claimRatePct: number | null;
  cases: ClaimRateCase[];
};

export type ClaimRatePo = {
  poId: number;
  poNumber: string;
  poDate: string | null;
  quantity: number;
  claims: number;
  claimRatePct: number | null;
  lines: ClaimRateLine[];
};

export type FactoryClaimRates = {
  quantity: number;
  claims: number;
  claimRatePct: number | null;
  pos: ClaimRatePo[];
};

function rate(claims: number, quantity: number): number | null {
  if (quantity <= 0) return null;
  return Math.round((claims * 10000) / quantity) / 100;
}

function daysExpr(): string {
  return `CASE
    WHEN td.warranty_start_date IS NOT NULL AND TRIM(td.warranty_start_date) != ''
    THEN CAST(
      julianday(date(datetime(t.timestamp / 1000, 'unixepoch', '+7 hours')))
      - julianday(date(substr(td.warranty_start_date, 1, 10), '-14 days'))
    AS INTEGER)
    WHEN td.days_to_repair IS NOT NULL
    THEN td.days_to_repair + 14
    ELSE NULL
  END`;
}

export async function listFactoryClaimRates(factoryId: string): Promise<FactoryClaimRates> {
  const factories = await listFactories();
  const factory = factories.find((item) => item.id === factoryId);
  if (!factory) return { quantity: 0, claims: 0, claimRatePct: null, pos: [] };

  const skuMapRes = await getDb().execute(`SELECT sku, status, factory_id FROM sku_factory_map`);
  const skuChoices = new Map<string, { status: string; factoryId: string | null }>();
  for (const raw of skuMapRes.rows) {
    const row = raw as Record<string, unknown>;
    skuChoices.set(String(row.sku ?? "").trim(), {
      status: String(row.status ?? ""),
      factoryId: row.factory_id != null ? String(row.factory_id) : null,
    });
  }
  const lineFactoryId = (sku: string, supplierName: string | null): string | null => {
    const choice = skuChoices.get(sku.trim());
    if (choice?.status === "excluded") return null;
    if (choice?.status === "confirmed" && choice.factoryId) return choice.factoryId;
    return resolveFactoryId(supplierName, factories);
  };

  const days = daysExpr();
  const [poLinesRes, caseResult] = await Promise.all([
    getDb().execute(`
      SELECT
        p.id AS po_id,
        COALESCE(NULLIF(NULLIF(TRIM(p.reference), ''), '-'), p.po_number) AS po_number,
        p.po_date,
        p.supplier_name,
        l.sku,
        l.product_name,
        l.quantity
      FROM (
        SELECT po_id, TRIM(sku) AS sku,
               MAX(product_name) AS product_name,
               SUM(quantity) AS quantity
        FROM purchase_order_lines
        WHERE sku IS NOT NULL AND TRIM(sku) != ''
        GROUP BY po_id, TRIM(sku)
      ) l
      JOIN purchase_orders p ON p.id = l.po_id
      WHERE p.is_foreign = 1
        AND p.is_foc = 0
        AND p.status IN ('Success', 'Partial Transfer')
        AND l.sku IS NOT NULL
        AND TRIM(l.sku) != ''
      ORDER BY p.po_date DESC, po_number, l.sku
    `),
    getDb().execute(`
      SELECT
        m.po_id,
        TRIM(m.sku) AS sku,
        m.task_id,
        m.task_number,
        p.supplier_name,
        date(datetime(t.timestamp / 1000, 'unixepoch', '+7 hours')) AS opened_on,
        td.product_serial AS serial,
        td.warranty_id,
        td.customer_guid,
        td.warranty_serial
      FROM po_case_matches m
      JOIN tasks t ON t.id = m.task_id
      JOIN purchase_orders p ON p.id = m.po_id
      LEFT JOIN task_details td ON td.task_id = m.task_id
      WHERE m.match_tier != 'gray'
        AND m.po_id IS NOT NULL
        AND t.status != 'VOIDED'
        AND m.task_type = 'claim'
        AND ${days} IS NOT NULL
        AND ${days} <= 365
        AND p.is_foreign = 1
        AND p.is_foc = 0
        AND p.status IN ('Success', 'Partial Transfer')
      ORDER BY opened_on DESC, m.task_number
    `),
  ]);

  const grouped = new Map<number, ClaimRatePo>();
  for (const raw of poLinesRes.rows) {
    const row = raw as Record<string, unknown>;
    const sku = String(row.sku ?? "");
    const supplierName = row.supplier_name != null ? String(row.supplier_name) : null;
    if (lineFactoryId(sku, supplierName) !== factoryId) continue;
    const poId = Number(row.po_id);
    const quantity = Number(row.quantity ?? 0);
    const line: ClaimRateLine = {
      sku,
      productName: String(row.product_name ?? "").trim() || sku,
      quantity,
      claims: 0,
      claimRatePct: rate(0, quantity),
      cases: [],
    };
    const existing = grouped.get(poId);
    if (existing) {
      existing.lines.push(line);
    } else {
      grouped.set(poId, {
        poId,
        poNumber: String(row.po_number ?? ""),
        poDate: row.po_date != null ? String(row.po_date).slice(0, 10) : null,
        quantity: 0,
        claims: 0,
        claimRatePct: null,
        lines: [line],
      });
    }
  }

  // Deduplicate matched claim cases to unique physical units for this factory
  const factoryClaims: {
    id: string;
    poId: number;
    sku: string;
    taskNumber: string;
    openedOn: string | null;
    productSerial: string;
    warrantyId: string | null;
    customerGuid: string | null;
    warrantySerial: string | null;
  }[] = [];

  for (const raw of caseResult.rows) {
    const row = raw as Record<string, unknown>;
    const sku = String(row.sku ?? "");
    const supplierName = row.supplier_name != null ? String(row.supplier_name) : null;
    if (lineFactoryId(sku, supplierName) !== factoryId) continue;
    factoryClaims.push({
      id: String(row.task_id ?? ""),
      poId: Number(row.po_id),
      sku,
      taskNumber: String(row.task_number ?? ""),
      openedOn: row.opened_on != null ? String(row.opened_on) : null,
      productSerial: row.serial != null ? String(row.serial).trim() : "",
      warrantyId: row.warranty_id != null ? String(row.warranty_id).trim() || null : null,
      customerGuid: row.customer_guid != null ? String(row.customer_guid).trim() || null : null,
      warrantySerial: row.warranty_serial != null ? String(row.warranty_serial).trim() || null : null,
    });
  }

  const uniqueClaims = groupByPhysicalUnit(factoryClaims).map((unitCases) => {
    unitCases.sort(
      (a, b) =>
        (b.openedOn ?? "").localeCompare(a.openedOn ?? "") ||
        b.taskNumber.localeCompare(a.taskNumber)
    );
    return unitCases[0];
  });

  for (const c of uniqueClaims) {
    const po = grouped.get(c.poId);
    const line = po?.lines.find((item) => item.sku === c.sku);
    if (!line) continue;
    if (line.cases.some((item) => item.taskId === c.id)) continue;
    line.cases.push({
      taskId: c.id,
      taskNumber: c.taskNumber,
      openedOn: c.openedOn,
      serial: c.productSerial,
    });
    line.claims = line.cases.length;
    line.claimRatePct = rate(line.claims, line.quantity);
  }

  const pos = [...grouped.values()].map((po) => {
    const quantity = po.lines.reduce((sum, line) => sum + line.quantity, 0);
    const claims = po.lines.reduce((sum, line) => sum + line.claims, 0);
    po.lines.sort((a, b) => (b.claimRatePct ?? -1) - (a.claimRatePct ?? -1) || b.claims - a.claims);
    return { ...po, quantity, claims, claimRatePct: rate(claims, quantity) };
  });
  pos.sort((a, b) => (b.claimRatePct ?? -1) - (a.claimRatePct ?? -1) || (b.poDate ?? "").localeCompare(a.poDate ?? ""));

  const quantity = pos.reduce((sum, po) => sum + po.quantity, 0);
  const claims = pos.reduce((sum, po) => sum + po.claims, 0);
  return { quantity, claims, claimRatePct: rate(claims, quantity), pos };
}
