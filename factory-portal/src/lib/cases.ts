import { getDb } from "./db";
import { thisYearRange } from "./bangkok";
import { type CaseStatus, type CompType } from "./compensation";
import { ensurePortal, listFactories, resolveFactoryId, type FactoryRecord } from "./factories";
import { groupByPhysicalUnit } from "./unitDedup";

const SKU_CANONICAL_ALIAS: Record<string, string> = {
  ATB92116: "ATB092116",
  CTB092116: "ATB092116",
  ATB92053: "ATB092053",
  CTB014011: "ATB014011",
  CTB092037: "ATB092037",
  CTB092068: "ATB092068",
};

function canonicalSku(sku: string): string {
  const trimmed = sku.trim();
  return SKU_CANONICAL_ALIAS[trimmed.toUpperCase()] ?? trimmed;
}

export type { CaseStatus, CompType };

export type PortalCase = {
  id: string;
  taskNumber: string;
  sku: string;
  model: string;
  serial: string;
  symptomOriginal: string;
  openedOn: string | null;
  daysInWarranty: number | null;
  factoryId: string;
  status: CaseStatus;
  compType: string | null;
  amount: number | null;
  note: string | null;
  reason: string | null;
  replacementCost: number | null;
  submittedAt: string | null;
  updatedAt: string | null;
  recordedAt: string | null;
  recordedCompType: string | null;
  recordedAmount: number | null;
  recordedNote: string | null;
  poId: number | null;
  poNumber: string | null;
  poDate: string | null;
  repeatCount: number;
  relatedCaseNumbers: string[];
  /** Internal physical-unit matching fields (populated during query). */
  warrantyId?: string | null;
  customerGuid?: string | null;
  warrantySerial?: string | null;
};

const WARRANTY_DAYS = 365;

type DecisionRow = {
  factoryId: string;
  decision: string;
  compType: string | null;
  amount: number | null;
  note: string | null;
  reason: string | null;
  status: string;
  submittedAt: string | null;
  updatedAt: string | null;
};

type RecordedInfo = {
  compType: string | null;
  amount: number | null;
  note: string | null;
  recordedAt: string | null;
};

type PoInfo = {
  poId: number;
  poNumber: string;
  poDate: string | null;
};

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

function symptomExpr(): string {
  return `CASE
    WHEN TRIM(COALESCE(td.issue_group, '')) != ''
      AND TRIM(COALESCE(td.issue_description, '')) != ''
      AND TRIM(td.issue_group) != TRIM(td.issue_description)
    THEN TRIM(td.issue_group) || ' — ' || TRIM(td.issue_description)
    WHEN TRIM(COALESCE(td.issue_group, '')) != '' THEN TRIM(td.issue_group)
    ELSE TRIM(COALESCE(td.issue_description, ''))
  END`;
}

function asStatus(decision: DecisionRow | undefined): CaseStatus {
  if (!decision) return "waiting";
  if (decision.status === "confirmed") return "confirmed";
  if (decision.status === "returned") return "returned";
  if (decision.status === "rejected" || decision.decision === "rejected") return "rejected";
  return "proposed";
}

type SkuChoice = { status: string; factoryId: string | null };

async function loadSkuChoices(): Promise<Map<string, SkuChoice>> {
  await getDb().execute(`
    CREATE TABLE IF NOT EXISTS sku_factory_map (
      sku TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      factory_id TEXT,
      reason TEXT,
      updated_at TEXT
    )
  `);
  const result = await getDb().execute(`SELECT sku, status, factory_id FROM sku_factory_map`);
  const map = new Map<string, SkuChoice>();
  for (const raw of result.rows) {
    const row = raw as Record<string, unknown>;
    map.set(String(row.sku ?? "").trim(), {
      status: String(row.status ?? ""),
      factoryId: row.factory_id != null ? String(row.factory_id) : null,
    });
  }
  return map;
}

function assignFactory(
  row: Record<string, unknown>,
  skuChoices: Map<string, SkuChoice>,
  factories: FactoryRecord[]
): string | null {
  const sku = row.sku != null ? String(row.sku).trim() : "";
  const choice = skuChoices.get(sku) ?? skuChoices.get(canonicalSku(sku));
  if (choice?.status === "excluded") return null;
  if (choice?.status === "confirmed" && choice.factoryId) return choice.factoryId;
  const supplier = row.supplier_name != null ? String(row.supplier_name) : "";
  return resolveFactoryId(supplier, factories);
}

async function latestPoCosts(): Promise<Map<string, number>> {
  const result = await getDb().execute(`
    SELECT sku, unit_cost FROM (
      SELECT TRIM(l.sku) AS sku, l.unit_cost AS unit_cost,
             ROW_NUMBER() OVER (PARTITION BY TRIM(l.sku) ORDER BY p.po_date DESC, p.id DESC) AS rn
      FROM purchase_order_lines l
      JOIN purchase_orders p ON p.id = l.po_id
      WHERE l.unit_cost IS NOT NULL AND l.unit_cost > 0 AND l.sku IS NOT NULL AND TRIM(l.sku) != ''
        AND p.status != 'Voided'
    )
    WHERE rn = 1
  `);
  const costs = new Map<string, number>();
  for (const raw of result.rows) {
    const row = raw as Record<string, unknown>;
    const sku = String(row.sku ?? "").trim();
    const cost = Number(row.unit_cost ?? 0);
    costs.set(sku, cost);
    const canon = canonicalSku(sku);
    if (!costs.has(canon)) costs.set(canon, cost);
  }
  return costs;
}

function mapTask(
  row: Record<string, unknown>,
  decision: DecisionRow | undefined,
  skuChoices: Map<string, SkuChoice>,
  factories: FactoryRecord[],
  costs: Map<string, number>,
  recorded: RecordedInfo | undefined,
  po: PoInfo | undefined,
  forcedFactoryId?: string
): PortalCase | null {
  const factoryId = forcedFactoryId ?? assignFactory(row, skuChoices, factories);
  if (!factoryId) return null;
  const days = row.days_from_register != null ? Number(row.days_from_register) : null;
  const sku = row.sku != null ? String(row.sku).trim() : "";
  const recordedOnly = !decision && recorded;
  return {
    id: String(row.id ?? ""),
    taskNumber: String(row.task_number ?? ""),
    sku,
    model: row.product_model != null ? String(row.product_model).trim() : "",
    serial: row.product_serial != null ? String(row.product_serial).trim() : "",
    symptomOriginal: row.symptom != null ? String(row.symptom).trim() : "",
    openedOn: row.opened_on != null ? String(row.opened_on) : null,
    daysInWarranty: Number.isFinite(days as number) ? days : null,
    factoryId,
    status: recordedOnly ? "recorded" : asStatus(decision),
    compType: decision?.compType ?? recorded?.compType ?? null,
    amount: decision?.amount ?? recorded?.amount ?? null,
    note: decision?.note ?? (recordedOnly ? recorded?.note ?? null : null),
    reason: decision?.reason ?? null,
    replacementCost: costs.get(sku) ?? costs.get(canonicalSku(sku)) ?? null,
    submittedAt: decision?.submittedAt ?? null,
    updatedAt: decision?.updatedAt ?? null,
    recordedAt: recorded?.recordedAt ?? null,
    recordedCompType: recorded?.compType ?? null,
    recordedAmount: recorded?.amount ?? null,
    recordedNote: recorded?.note ?? null,
    poId: po?.poId ?? null,
    poNumber: po?.poNumber ?? null,
    poDate: po?.poDate ?? null,
    repeatCount: 1,
    relatedCaseNumbers: [],
    warrantyId: row.warranty_id != null ? String(row.warranty_id).trim() || null : null,
    customerGuid: row.customer_guid != null ? String(row.customer_guid).trim() || null : null,
    warrantySerial: row.warranty_serial != null ? String(row.warranty_serial).trim() || null : null,
  };
}

async function decisionMap(): Promise<Map<string, DecisionRow>> {
  const result = await getDb().execute(
    `SELECT task_id, factory_id, decision, comp_type, amount, note, reason, status, submitted_at, updated_at
     FROM factory_portal_decisions`
  );
  const map = new Map<string, DecisionRow>();
  for (const row of result.rows) {
    const record = row as Record<string, unknown>;
    map.set(String(record.task_id), {
      factoryId: String(record.factory_id ?? ""),
      decision: String(record.decision ?? ""),
      compType: record.comp_type != null ? String(record.comp_type) : null,
      amount: record.amount != null ? Number(record.amount) : null,
      note: record.note != null ? String(record.note) : null,
      reason: record.reason != null ? String(record.reason) : null,
      status: String(record.status ?? ""),
      submittedAt: record.submitted_at != null ? String(record.submitted_at) : null,
      updatedAt: record.updated_at != null ? String(record.updated_at) : null,
    });
  }
  return map;
}

async function ensureAmountPerTask(): Promise<void> {
  const info = await getDb().execute(`PRAGMA table_info(claim_comp_batch_tasks)`);
  const hasShare = info.rows.some((row) => String((row as Record<string, unknown>).name) === "amount_per_task");
  if (!hasShare) {
    await getDb().execute(`ALTER TABLE claim_comp_batch_tasks ADD COLUMN amount_per_task REAL`);
  }
}

async function recordedMap(): Promise<Map<string, RecordedInfo>> {
  await ensureAmountPerTask();
  const result = await getDb().execute(`
    SELECT task_id, comp_type, amount, note, created_at FROM (
      SELECT bt.task_id AS task_id,
             b.comp_type AS comp_type,
             bt.amount_per_task AS amount,
             b.note AS note,
             b.created_at AS created_at,
             ROW_NUMBER() OVER (PARTITION BY bt.task_id ORDER BY b.created_at DESC, b.id DESC) AS rn
      FROM claim_comp_batch_tasks bt
      JOIN claim_comp_batches b ON b.id = bt.batch_id
    )
    WHERE rn = 1
  `);
  const map = new Map<string, RecordedInfo>();
  for (const raw of result.rows) {
    const row = raw as Record<string, unknown>;
    map.set(String(row.task_id ?? ""), {
      compType: row.comp_type != null ? String(row.comp_type) : null,
      amount: row.amount != null ? Number(row.amount) : null,
      note: row.note != null ? String(row.note) : null,
      recordedAt: row.created_at != null ? String(row.created_at) : null,
    });
  }
  return map;
}

async function poMap(): Promise<Map<string, PoInfo>> {
  const result = await getDb().execute(`
    SELECT
      m.task_id,
      m.po_id,
      COALESCE(
        NULLIF(NULLIF(TRIM(p.reference), ''), '-'),
        NULLIF(TRIM(m.po_number_out), ''),
        p.po_number
      ) AS po_number,
      substr(COALESCE(p.po_date, m.po_date), 1, 10) AS po_date
    FROM po_case_matches m
    LEFT JOIN purchase_orders p ON p.id = m.po_id
    WHERE m.po_id IS NOT NULL
      AND m.match_tier != 'gray'
  `);
  const map = new Map<string, PoInfo>();
  for (const raw of result.rows) {
    const row = raw as Record<string, unknown>;
    const poId = Number(row.po_id);
    if (!Number.isFinite(poId)) continue;
    map.set(String(row.task_id ?? ""), {
      poId,
      poNumber: String(row.po_number ?? "").trim() || `PO ${poId}`,
      poDate: row.po_date != null && String(row.po_date).trim() ? String(row.po_date).slice(0, 10) : null,
    });
  }
  return map;
}

async function selectOpenCases(): Promise<PortalCase[]> {
  await ensurePortal();
  const db = getDb();
  const year = thisYearRange();
  const days = daysExpr();
  const opened = `date(datetime(t.timestamp / 1000, 'unixepoch', '+7 hours'))`;
  const result = await db.execute({
    sql: `
      SELECT
        t.id,
        t.task_number,
        td.sku,
        td.product_model,
        td.product_serial,
        td.warranty_id,
        td.customer_guid,
        td.warranty_serial,
        m.supplier_name,
        ${symptomExpr()} AS symptom,
        ${opened} AS opened_on,
        ${days} AS days_from_register
      FROM tasks t
      JOIN task_details td ON td.task_id = t.id
      LEFT JOIN po_case_matches m ON m.task_id = t.id
      LEFT JOIN (
        SELECT task_id FROM claim_comp_batch_tasks GROUP BY task_id
      ) bt ON bt.task_id = t.id
      WHERE t.status != 'VOIDED'
        AND bt.task_id IS NULL
        AND ${opened} >= ?
        AND ${opened} <= ?
        AND ${days} IS NOT NULL
        AND ${days} <= ${WARRANTY_DAYS}
        AND LENGTH(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(TRIM(COALESCE(td.product_serial, ''))), '-', ''), ' ', ''), '.', ''), '/', '')) >= 5
        AND NOT (
          TRIM(COALESCE(td.issue_group, '')) = ''
          AND TRIM(COALESCE(td.issue_description, '')) = ''
        )
      ORDER BY ${days} DESC, t.task_number ASC
    `,
    args: [year.from, year.to],
  });
  const [decisions, skuChoices, factories, costs, recorded, pos] = await Promise.all([
    decisionMap(),
    loadSkuChoices(),
    listFactories(),
    latestPoCosts(),
    recordedMap(),
    poMap(),
  ]);
  const cases: PortalCase[] = [];
  for (const row of result.rows) {
    const id = String((row as Record<string, unknown>).id);
    const mapped = mapTask(
      row as Record<string, unknown>,
      decisions.get(id),
      skuChoices,
      factories,
      costs,
      recorded.get(id),
      pos.get(id)
    );
    if (mapped) cases.push(mapped);
  }
  return cases;
}

/** Every compensated job for this factory, plus confirmed portal decisions that are no longer in the open queue. */
async function selectHistory(factoryId: string): Promise<PortalCase[]> {
  await ensurePortal();
  const opened = `date(datetime(t.timestamp / 1000, 'unixepoch', '+7 hours'))`;
  const result = await getDb().execute({
    sql: `
      SELECT
        t.id,
        t.task_number,
        td.sku,
        td.product_model,
        td.product_serial,
        td.warranty_id,
        td.customer_guid,
        td.warranty_serial,
        m.supplier_name,
        ${symptomExpr()} AS symptom,
        ${opened} AS opened_on,
        ${daysExpr()} AS days_from_register
      FROM tasks t
      JOIN task_details td ON td.task_id = t.id
      LEFT JOIN po_case_matches m ON m.task_id = t.id
      WHERE t.status != 'VOIDED'
        AND (
          t.id IN (SELECT task_id FROM claim_comp_batch_tasks)
          OR t.id IN (
            SELECT task_id FROM factory_portal_decisions
            WHERE factory_id = ? AND status = 'confirmed'
          )
        )
      ORDER BY t.task_number ASC
    `,
    args: [factoryId],
  });
  const [decisions, skuChoices, factories, costs, recorded, pos] = await Promise.all([
    decisionMap(),
    loadSkuChoices(),
    listFactories(),
    latestPoCosts(),
    recordedMap(),
    poMap(),
  ]);
  const cases: PortalCase[] = [];
  for (const raw of result.rows) {
    const row = raw as Record<string, unknown>;
    const id = String(row.id ?? "");
    const decision = decisions.get(id);
    if (decision && decision.factoryId !== factoryId) continue;
    const mapped = mapTask(
      row,
      decision,
      skuChoices,
      factories,
      costs,
      recorded.get(id),
      pos.get(id),
      decision ? factoryId : undefined
    );
    if (!mapped || mapped.factoryId !== factoryId) continue;
    if (!recorded.has(id) && mapped.status !== "confirmed") continue;
    cases.push(mapped);
  }
  return cases;
}

export async function replacementPoCost(sku: string): Promise<number | null> {
  const costs = await latestPoCosts();
  const cost = costs.get(sku.trim()) ?? costs.get(canonicalSku(sku));
  return cost != null && cost > 0 ? cost : null;
}

const STATUS_PRIORITY: Record<CaseStatus, number> = {
  confirmed: 6,
  recorded: 5,
  proposed: 4,
  rejected: 3,
  returned: 2,
  waiting: 1,
};

function pickCanonicalCase(group: PortalCase[]): PortalCase {
  if (group.length === 1) return group[0];
  const sorted = [...group].sort((a, b) => {
    const pa = STATUS_PRIORITY[a.status] ?? 0;
    const pb = STATUS_PRIORITY[b.status] ?? 0;
    if (pa !== pb) return pb - pa;
    const aIsClm = a.taskNumber.startsWith("CLM-") ? 1 : 0;
    const bIsClm = b.taskNumber.startsWith("CLM-") ? 1 : 0;
    if (aIsClm !== bIsClm) return bIsClm - aIsClm;
    const oa = a.openedOn ?? "";
    const ob = b.openedOn ?? "";
    if (oa !== ob) return ob.localeCompare(oa);
    return b.taskNumber.localeCompare(a.taskNumber);
  });
  const primary = sorted[0];
  const related = group
    .filter((item) => item.id !== primary.id)
    .sort((a, b) => (a.openedOn ?? "").localeCompare(b.openedOn ?? "") || a.taskNumber.localeCompare(b.taskNumber))
    .map((item) => item.taskNumber)
    .filter(Boolean);
  return {
    ...primary,
    repeatCount: group.length,
    relatedCaseNumbers: related,
  };
}

function dedupeCasesByUnit(cases: PortalCase[]): PortalCase[] {
  const groups = groupByPhysicalUnit(
    cases.map((c) => ({
      ...c,
      productSerial: c.serial,
    }))
  );
  return groups.map((group) => pickCanonicalCase(group));
}

export async function listOpenCases(): Promise<PortalCase[]> {
  const open = await selectOpenCases();
  // Group per factory so distinct factories can never collide, and exclude any unit already compensated
  const byFactory = new Map<string, PortalCase[]>();
  for (const row of open) {
    const arr = byFactory.get(row.factoryId);
    if (arr) arr.push(row);
    else byFactory.set(row.factoryId, [row]);
  }
  const out: PortalCase[] = [];
  for (const [factoryId, rows] of byFactory) {
    const history = await selectHistory(factoryId);
    const seen = new Set(rows.map((r) => r.id));
    const combined = [...rows, ...history.filter((h) => !seen.has(h.id))];
    const deduped = dedupeCasesByUnit(combined);
    for (const item of deduped) {
      if (item.status !== "recorded" && item.status !== "confirmed") {
        out.push(item);
      }
    }
  }
  return out;
}

export async function listFactoryCases(factoryId: string): Promise<PortalCase[]> {
  const open = (await selectOpenCases()).filter((row) => row.factoryId === factoryId);
  const history = await selectHistory(factoryId);
  const seen = new Set(open.map((row) => row.id));
  return dedupeCasesByUnit([...open, ...history.filter((row) => !seen.has(row.id))]);
}

export async function submitDecision(input: {
  factoryId: string;
  taskId: string;
  decision: "approved" | "rejected";
  compType: CompType | null;
  amount: number | null;
  note: string | null;
  reason: string | null;
}): Promise<{ ok: true; taskNumber: string } | { ok: false; error: string }> {
  const cases = await listOpenCases();
  const current = cases.find((row) => row.id === input.taskId && row.factoryId === input.factoryId);
  if (!current) return { ok: false, error: "This case is not open for a decision." };
  if (current.status === "proposed" || current.status === "rejected" || current.status === "confirmed") {
    return { ok: false, error: "This case was already submitted and is waiting for review." };
  }
  const now = new Date().toISOString();
  const status = input.decision === "approved" ? "proposed" : "rejected";
  await getDb().execute({
    sql: `INSERT INTO factory_portal_decisions (
            task_id, factory_id, task_number, sku, decision, comp_type, amount, note, reason, status, submitted_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(task_id) DO UPDATE SET
            factory_id = excluded.factory_id,
            task_number = excluded.task_number,
            sku = excluded.sku,
            decision = excluded.decision,
            comp_type = excluded.comp_type,
            amount = excluded.amount,
            note = excluded.note,
            reason = excluded.reason,
            status = excluded.status,
            submitted_at = excluded.submitted_at,
            updated_at = excluded.updated_at`,
    args: [
      current.id,
      input.factoryId,
      current.taskNumber,
      current.sku || null,
      input.decision,
      input.compType,
      input.amount,
      input.note,
      input.reason,
      status,
      now,
      now,
    ],
  });

  // Append immutable history entry so negotiation rounds, uplift, and overturns are never lost
  try {
    const db = getDb();
    const prev = await db.execute({
      sql: `SELECT COALESCE(MAX(round_no), 0) AS max_round, COUNT(*) AS cnt
            FROM factory_decision_history
            WHERE task_id = ?`,
      args: [current.id],
    });
    const prevRow = prev.rows[0] as Record<string, unknown> | undefined;
    const roundNo = Number(prevRow?.cnt ?? 0) === 0 ? 1 : Number(prevRow?.max_round ?? 0) + 1;
    await db.execute({
      sql: `INSERT INTO factory_decision_history (
              task_id, task_number, factory_id, round_no, actor, action,
              decision, comp_type, amount, note, reason, reason_tag, created_at
            ) VALUES (?, ?, ?, ?, 'factory', ?, ?, ?, ?, ?, ?, NULL, ?)`,
      args: [
        current.id,
        current.taskNumber,
        input.factoryId,
        roundNo,
        status,
        input.decision,
        input.compType,
        input.amount,
        input.note,
        input.reason,
        now,
      ],
    });
  } catch (err) {
    console.error("[factory-portal] failed to append decision history", err);
  }

  return { ok: true, taskNumber: current.taskNumber };
}
