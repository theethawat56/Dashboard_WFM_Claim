import { getDb } from "../db";
import { ensureNewColumns } from "../migrate";
import { bangkokDate } from "../bangkokDate";
import { canonicalSku } from "../sync/poMatch";
import { groupByPhysicalUnit } from "../unitDedup";
import { ensureClaimCompTables } from "./claimCompensations";
import { listPortalFactories, matchFactoryId } from "./factoryPortalDecisions";
import { confirmedSkuFactories } from "./skuFactoryMap";
import type { CompType } from "@/types/dashboard";
import {
  COMP_TYPE_ORDER,
  type CompTypeBreakdownItem,
  type FactoryRecoveryResponse,
  type FactoryRecoveryRow,
  type RecoveryBatchItem,
  type RecoveryCaseTimelineRow,
  type RecoveryModelRow,
  type RecoveryRange,
  type RecoveryTimingStats,
  type WaitingAgingBuckets,
} from "@/types/factoryRecovery";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function daysBetweenYmd(fromYmd: string | null | undefined, toYmd: string | null | undefined): number | null {
  if (!fromYmd || !toYmd) return null;
  if (!/^\d{4}-\d{2}-\d{2}/.test(fromYmd) || !/^\d{4}-\d{2}-\d{2}/.test(toYmd)) return null;
  const a = Date.parse(`${fromYmd.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toYmd.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function summarizeNumbers(values: number[]): {
  avg: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
} {
  if (values.length === 0) return { avg: null, median: null, min: null, max: null };
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    avg: round1(sum / sorted.length),
    median: round1(median),
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
}

type TimingAccumulator = {
  recoveredDays: number[];
  fromSentDays: number[];
  fromRespondedDays: number[];
  waitingDays: number[];
  aging: WaitingAgingBuckets;
};

function newTimingAcc(): TimingAccumulator {
  return {
    recoveredDays: [],
    fromSentDays: [],
    fromRespondedDays: [],
    waitingDays: [],
    aging: { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 },
  };
}

function finalizeTiming(acc: TimingAccumulator): RecoveryTimingStats {
  const rec = summarizeNumbers(acc.recoveredDays);
  const sent = summarizeNumbers(acc.fromSentDays);
  const resp = summarizeNumbers(acc.fromRespondedDays);
  const wait = summarizeNumbers(acc.waitingDays);
  return {
    recovered_sample: acc.recoveredDays.length,
    avg_days: rec.avg,
    median_days: rec.median,
    min_days: rec.min,
    max_days: rec.max,
    sent_sample: acc.fromSentDays.length,
    avg_days_from_sent: sent.avg,
    responded_sample: acc.fromRespondedDays.length,
    avg_days_from_responded: resp.avg,
    waiting_sample: acc.waitingDays.length,
    avg_waiting_days: wait.avg,
    median_waiting_days: wait.median,
    max_waiting_days: wait.max,
    aging: acc.aging,
  };
}

function normalizeSupplier(value: string | null | undefined): string {
  return (value ?? "")
    .toUpperCase()
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCompType(raw: unknown): CompType {
  const s = String(raw ?? "").trim();
  if (
    s === "replacement" ||
    s === "spare_parts" ||
    s === "deduce" ||
    s === "cost_refund"
  ) {
    return s;
  }
  return "cost_refund";
}

function rangeStartYmd(range: RecoveryRange): string | null {
  const today = bangkokDate();
  if (range === "all") return null;
  if (range === "2026") return "2026-01-01";
  const days = range === "30d" ? 30 : 90;
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function emptyByType(): Record<CompType, { cases: number; batches: number; amount: number }> {
  return {
    replacement: { cases: 0, batches: 0, amount: 0 },
    spare_parts: { cases: 0, batches: 0, amount: 0 },
    deduce: { cases: 0, batches: 0, amount: 0 },
    cost_refund: { cases: 0, batches: 0, amount: 0 },
  };
}

function emptyModelByType(): Record<CompType, { cases: number; amount: number }> {
  return {
    replacement: { cases: 0, amount: 0 },
    spare_parts: { cases: 0, amount: 0 },
    deduce: { cases: 0, amount: 0 },
    cost_refund: { cases: 0, amount: 0 },
  };
}

export async function getFactoryRecovery(
  range: RecoveryRange = "all"
): Promise<FactoryRecoveryResponse> {
  await ensureNewColumns();
  await ensureClaimCompTables();
  const db = getDb();
  const todayYmd = bangkokDate();
  const fromYmd = rangeStartYmd(range);

  const [portals, confirmedSkus, latestSkuPoRes, batchesRes, batchTasksRes, requestedRes] =
    await Promise.all([
      listPortalFactories(),
      confirmedSkuFactories(),
      db.execute(`
        SELECT sku, supplier_name, product_name, unit_cost FROM (
          SELECT
            TRIM(l.sku) AS sku,
            TRIM(COALESCE(p.supplier_name, '')) AS supplier_name,
            TRIM(COALESCE(l.product_name, '')) AS product_name,
            COALESCE(l.unit_cost, 0) AS unit_cost,
            ROW_NUMBER() OVER (PARTITION BY TRIM(l.sku) ORDER BY p.po_date DESC, p.id DESC) AS rn
          FROM purchase_order_lines l
          JOIN purchase_orders p ON p.id = l.po_id
          WHERE p.is_foreign = 1 AND p.is_foc = 0 AND p.status != 'Voided'
            AND l.sku IS NOT NULL AND TRIM(l.sku) != ''
        )
        WHERE rn = 1
      `),
      db.execute(`
        SELECT id, TRIM(sku) AS sku, comp_type, COALESCE(amount, 0) AS amount, note, created_at
        FROM claim_comp_batches
        ORDER BY created_at DESC, id DESC
      `),
      db.execute(`
        SELECT
          bt.batch_id,
          bt.task_id,
          bt.task_number,
          COALESCE(bt.amount_per_task, 0) AS amount_per_task,
          b.comp_type,
          b.created_at AS batch_created_at,
          COALESCE(TRIM(td.sku), TRIM(b.sku), '') AS sku,
          COALESCE(TRIM(td.product_model), '') AS product_model,
          COALESCE(m.supplier_name, '') AS supplier_name,
          m.unit_cost AS match_unit_cost,
          d.factory_id AS decision_factory_id,
          date(datetime(t.timestamp / 1000, 'unixepoch', '+7 hours')) AS opened_on
        FROM claim_comp_batch_tasks bt
        JOIN claim_comp_batches b ON b.id = bt.batch_id
        LEFT JOIN tasks t ON t.id = bt.task_id
        LEFT JOIN task_details td ON td.task_id = bt.task_id
        LEFT JOIN po_case_matches m ON m.task_id = bt.task_id
        LEFT JOIN factory_portal_decisions d ON d.task_id = bt.task_id
      `),
      db.execute(`
        WITH requested AS (
          SELECT task_id FROM factory_submissions
          UNION
          SELECT task_id FROM claim_comp_batch_tasks
          UNION
          SELECT task_id FROM factory_portal_decisions
        )
        SELECT
          r.task_id,
          COALESCE(t.task_number, d.task_number, '') AS task_number,
          COALESCE(t.status, '') AS task_status,
          COALESCE(TRIM(td.sku), TRIM(d.sku), TRIM(m.sku), '') AS sku,
          COALESCE(TRIM(td.product_model), '') AS product_model,
          TRIM(COALESCE(td.warranty_id, '')) AS warranty_id,
          TRIM(COALESCE(td.customer_guid, '')) AS customer_guid,
          TRIM(COALESCE(td.warranty_serial, '')) AS warranty_serial,
          TRIM(COALESCE(td.product_serial, '')) AS product_serial,
          COALESCE(m.supplier_name, '') AS supplier_name,
          m.unit_cost AS match_unit_cost,
          d.factory_id AS decision_factory_id,
          d.decision,
          d.status AS decision_status,
          d.comp_type AS decision_comp_type,
          d.amount AS decision_amount,
          date(datetime(t.timestamp / 1000, 'unixepoch', '+7 hours')) AS opened_on,
          substr(COALESCE(fs.sent_at, ''), 1, 10) AS sent_on,
          substr(COALESCE(d.submitted_at, ''), 1, 10) AS responded_on,
          substr(COALESCE(fs.sent_at, d.submitted_at, ''), 1, 10) AS action_date
        FROM requested r
        LEFT JOIN tasks t ON t.id = r.task_id
        LEFT JOIN task_details td ON td.task_id = r.task_id
        LEFT JOIN po_case_matches m ON m.task_id = r.task_id
        LEFT JOIN factory_submissions fs ON fs.task_id = r.task_id
        LEFT JOIN factory_portal_decisions d ON d.task_id = r.task_id
      `),
    ]);

  // Factory lookup helpers
  const factoryNameById = new Map<string, string>();
  for (const p of portals) {
    factoryNameById.set(p.id, p.name);
  }
  factoryNameById.set("unmatched", "ยังไม่ระบุโรงงาน / อื่น ๆ");

  const resolveFactory = (
    decisionFactoryId: string | null | undefined,
    sku: string,
    supplierName: string | null | undefined
  ): { id: string; name: string } => {
    const dec = (decisionFactoryId ?? "").trim();
    if (dec && factoryNameById.has(dec)) {
      return { id: dec, name: factoryNameById.get(dec)! };
    }
    const cleanSku = sku.trim();
    const canon = canonicalSku(cleanSku);
    const mapped = confirmedSkus.get(cleanSku) ?? confirmedSkus.get(canon);
    const mappedId = mapped?.factoryId;
    if (mappedId && factoryNameById.has(mappedId)) {
      return { id: mappedId, name: factoryNameById.get(mappedId)! };
    }
    const sup = (supplierName ?? "").trim();
    if (sup) {
      const known = matchFactoryId(sup);
      if (known && factoryNameById.has(known)) {
        return { id: known, name: factoryNameById.get(known)! };
      }
      const norm = normalizeSupplier(sup);
      const hit = portals.find(
        (p) => normalizeSupplier(p.name) === norm || normalizeSupplier(p.match) === norm
      );
      if (hit) return { id: hit.id, name: hit.name };
      return { id: `sup:${norm}`, name: sup };
    }
    const fallbackPo = skuMeta.get(cleanSku) ?? skuMeta.get(canon);
    if (fallbackPo?.supplier_name) {
      const sup2 = fallbackPo.supplier_name;
      const known = matchFactoryId(sup2);
      if (known && factoryNameById.has(known)) {
        return { id: known, name: factoryNameById.get(known)! };
      }
      const norm = normalizeSupplier(sup2);
      const hit = portals.find(
        (p) => normalizeSupplier(p.name) === norm || normalizeSupplier(p.match) === norm
      );
      if (hit) return { id: hit.id, name: hit.name };
      return { id: `sup:${norm}`, name: sup2 };
    }
    return { id: "unmatched", name: "ยังไม่ระบุโรงงาน / อื่น ๆ" };
  };

  const skuMeta = new Map<
    string,
    { supplier_name: string; product_name: string; unit_cost: number }
  >();
  for (const raw of latestSkuPoRes.rows) {
    const r = raw as Record<string, unknown>;
    const sku = String(r.sku ?? "").trim();
    if (!sku) continue;
    const item = {
      supplier_name: String(r.supplier_name ?? "").trim(),
      product_name: String(r.product_name ?? "").trim() || sku,
      unit_cost: Number(r.unit_cost ?? 0),
    };
    skuMeta.set(sku, item);
    const canon = canonicalSku(sku);
    if (!skuMeta.has(canon)) skuMeta.set(canon, item);
  }

  // Index batch tasks by batch_id AND by task_id
  const tasksByBatch = new Map<
    number,
    {
      task_id: string;
      task_number: string;
      amount_per_task: number;
      sku: string;
      product_model: string;
      supplier_name: string;
      decision_factory_id: string | null;
      opened_on: string | null;
    }[]
  >();
  const compByTask = new Map<
    string,
    {
      total_amount: number;
      by_type: Map<CompType, number>;
      latest_batch_date: string;
    }
  >();

  for (const raw of batchTasksRes.rows) {
    const r = raw as Record<string, unknown>;
    const batchId = Number(r.batch_id);
    const taskId = String(r.task_id ?? "");
    const taskNumber = String(r.task_number ?? "");
    const amt = Number(r.amount_per_task ?? 0);
    const compType = normalizeCompType(r.comp_type);
    const batchDate = String(r.batch_created_at ?? "").slice(0, 10);

    const arr = tasksByBatch.get(batchId) ?? [];
    arr.push({
      task_id: taskId,
      task_number: taskNumber,
      amount_per_task: amt,
      sku: String(r.sku ?? "").trim(),
      product_model: String(r.product_model ?? "").trim(),
      supplier_name: String(r.supplier_name ?? "").trim(),
      decision_factory_id: r.decision_factory_id != null ? String(r.decision_factory_id) : null,
      opened_on: r.opened_on != null ? String(r.opened_on) : null,
    });
    tasksByBatch.set(batchId, arr);

    if (!fromYmd || (batchDate && batchDate >= fromYmd)) {
      let tc = compByTask.get(taskId);
      if (!tc) {
        tc = { total_amount: 0, by_type: new Map(), latest_batch_date: batchDate };
        compByTask.set(taskId, tc);
      }
      tc.total_amount += amt;
      tc.by_type.set(compType, (tc.by_type.get(compType) ?? 0) + amt);
      if (batchDate > tc.latest_batch_date) tc.latest_batch_date = batchDate;
    }
  }

  // Factory buckets
  type ModelBucket = {
    sku: string;
    product_name: string;
    requested_cases: number;
    requested_value: number;
    recovered_cases: number;
    waiting_cases: number;
    rejected_cases: number;
    recovered_amount: number;
    by_type: Record<CompType, { cases: number; amount: number }>;
  };

  type FactoryBucket = {
    factory_id: string;
    factory_name: string;
    requested_cases: number;
    requested_value: number;
    recovered_cases: number;
    waiting_cases: number;
    rejected_cases: number;
    proposed_cases: number;
    recovered_amount: number;
    by_type: Record<CompType, { cases: number; batches: number; amount: number }>;
    models: Map<string, ModelBucket>;
    batches: RecoveryBatchItem[];
  };

  const factoryBuckets = new Map<string, FactoryBucket>();
  const ensureFactory = (id: string, name: string): FactoryBucket => {
    let b = factoryBuckets.get(id);
    if (!b) {
      b = {
        factory_id: id,
        factory_name: name,
        requested_cases: 0,
        requested_value: 0,
        recovered_cases: 0,
        waiting_cases: 0,
        rejected_cases: 0,
        proposed_cases: 0,
        recovered_amount: 0,
        by_type: emptyByType(),
        models: new Map(),
        batches: [],
      };
      factoryBuckets.set(id, b);
    }
    return b;
  };

  const ensureModel = (
    fb: FactoryBucket,
    rawSku: string,
    modelHint?: string
  ): ModelBucket => {
    const sku = canonicalSku(rawSku) || rawSku.trim() || "UNKNOWN";
    let m = fb.models.get(sku);
    if (!m) {
      const meta = skuMeta.get(rawSku.trim()) ?? skuMeta.get(sku);
      const name =
        (modelHint && modelHint.trim()) ||
        (meta?.product_name && meta.product_name !== sku ? meta.product_name : sku);
      m = {
        sku,
        product_name: name,
        requested_cases: 0,
        requested_value: 0,
        recovered_cases: 0,
        waiting_cases: 0,
        rejected_cases: 0,
        recovered_amount: 0,
        by_type: emptyModelByType(),
      };
      fb.models.set(sku, m);
    }
    return m;
  };

  // 1. Aggregate actual compensation batches (exact Baht received — never undercounts!)
  const globalByType = emptyByType();
  let totalBatches = 0;

  for (const raw of batchesRes.rows) {
    const r = raw as Record<string, unknown>;
    const batchId = Number(r.id);
    const createdAt = String(r.created_at ?? "");
    const batchDate = createdAt.slice(0, 10);
    if (fromYmd && (!batchDate || batchDate < fromYmd)) continue;

    const batchSku = String(r.sku ?? "").trim();
    const compType = normalizeCompType(r.comp_type);
    const amount = Number(r.amount ?? 0);
    const note = r.note != null && String(r.note).trim() ? String(r.note).trim() : null;
    const linked = tasksByBatch.get(batchId) ?? [];

    // Split batch amount across the factories of its linked tasks (reconciles 100% to batch.amount)
    if (linked.length === 0) {
      const resolved = resolveFactory(null, batchSku, null);
      const fb = ensureFactory(resolved.id, resolved.name);
      const mb = ensureModel(fb, batchSku);
      fb.recovered_amount += amount;
      fb.by_type[compType].batches += 1;
      fb.by_type[compType].amount += amount;
      mb.recovered_amount += amount;
      mb.by_type[compType].amount += amount;
      fb.batches.push({
        id: batchId,
        sku: mb.sku,
        product_name: mb.product_name,
        comp_type: compType,
        amount: round2(amount),
        note,
        created_at: createdAt,
        task_count: 0,
        task_numbers: [],
      });
    } else {
      const sumPerTask = linked.reduce((acc, t) => acc + Math.max(0, t.amount_per_task), 0);
      const perFactory = new Map<
        string,
        {
          id: string;
          name: string;
          amount: number;
          tasks: typeof linked;
        }
      >();
      for (const lt of linked) {
        const resF = resolveFactory(
          lt.decision_factory_id,
          lt.sku || batchSku,
          lt.supplier_name
        );
        const share =
          sumPerTask > 0
            ? (amount * Math.max(0, lt.amount_per_task)) / sumPerTask
            : amount / linked.length;
        const entry = perFactory.get(resF.id) ?? {
          id: resF.id,
          name: resF.name,
          amount: 0,
          tasks: [],
        };
        entry.amount += share;
        entry.tasks.push(lt);
        perFactory.set(resF.id, entry);
      }

      for (const pf of perFactory.values()) {
        const fb = ensureFactory(pf.id, pf.name);
        fb.recovered_amount += pf.amount;
        fb.by_type[compType].batches += 1;
        fb.by_type[compType].amount += pf.amount;
        fb.by_type[compType].cases += pf.tasks.length;

        const firstTask = pf.tasks[0];
        const batchModel = ensureModel(
          fb,
          batchSku || firstTask?.sku || "",
          firstTask?.product_model
        );
        for (const lt of pf.tasks) {
          const share =
            sumPerTask > 0
              ? (amount * Math.max(0, lt.amount_per_task)) / sumPerTask
              : amount / linked.length;
          const mb = ensureModel(fb, lt.sku || batchSku, lt.product_model);
          mb.recovered_amount += share;
          mb.by_type[compType].amount += share;
          mb.by_type[compType].cases += 1;
        }

        fb.batches.push({
          id: batchId,
          sku: batchModel.sku,
          product_name: batchModel.product_name,
          comp_type: compType,
          amount: round2(pf.amount),
          note,
          created_at: createdAt,
          task_count: pf.tasks.length,
          task_numbers: pf.tasks.map((t) => t.task_number).filter(Boolean),
        });
      }
    }

    totalBatches += 1;
    globalByType[compType].batches += 1;
    globalByType[compType].amount += amount;
    globalByType[compType].cases += linked.length;
  }

  // 2. Aggregate requested cases deduplicated to unique physical units (1 physical machine = 1 requested unit)
  type ReqItem = {
    id: string;
    taskNumber: string;
    sku: string;
    modelHint: string;
    factoryId: string;
    factoryName: string;
    unitCost: number;
    state: "recovered" | "proposed" | "waiting" | "rejected";
    openedOn: string;
    sentOn: string;
    respondedOn: string;
    compDate: string;
    compAmount: number;
    compTypes: CompType[];
    refDate: string;
    warrantyId: string | null;
    customerGuid: string | null;
    warrantySerial: string | null;
    productSerial: string | null;
  };
  const STATE_RANK: Record<ReqItem["state"], number> = {
    recovered: 4,
    proposed: 3,
    waiting: 2,
    rejected: 1,
  };

  const reqItems: ReqItem[] = [];
  for (const raw of requestedRes.rows) {
    const r = raw as Record<string, unknown>;
    const taskId = String(r.task_id ?? "");
    const taskStatus = String(r.task_status ?? "");
    const compInfo = compByTask.get(taskId);
    const hasComp = Boolean(compInfo);
    if (taskStatus === "VOIDED" && !hasComp) continue;

    const openedOn = r.opened_on != null ? String(r.opened_on).slice(0, 10) : "";
    const sentOn = r.sent_on != null ? String(r.sent_on).slice(0, 10) : "";
    const respondedOn = r.responded_on != null ? String(r.responded_on).slice(0, 10) : "";
    const actionDate = r.action_date != null ? String(r.action_date).slice(0, 10) : "";
    const compDate = compInfo?.latest_batch_date ?? "";
    const refDate = compDate || actionDate || openedOn;
    if (fromYmd && refDate && refDate < fromYmd) continue;

    const rawSku = String(r.sku ?? "").trim();
    const modelHint = String(r.product_model ?? "").trim();
    const supplierName = String(r.supplier_name ?? "").trim();
    const decisionFactoryId =
      r.decision_factory_id != null ? String(r.decision_factory_id) : null;

    const resolved = resolveFactory(decisionFactoryId, rawSku, supplierName);
    const matchUnitCost = r.match_unit_cost != null ? Number(r.match_unit_cost) : 0;
    const fallbackUnitCost =
      skuMeta.get(rawSku)?.unit_cost ?? skuMeta.get(canonicalSku(rawSku))?.unit_cost ?? 0;
    const unitCost = matchUnitCost > 0 ? matchUnitCost : fallbackUnitCost;

    const decision = String(r.decision ?? "");
    const decStatus = String(r.decision_status ?? "");
    let state: ReqItem["state"] = "waiting";
    if (hasComp) state = "recovered";
    else if (decision === "rejected" || decStatus === "rejected") state = "rejected";
    else if (decStatus === "proposed") state = "proposed";

    reqItems.push({
      id: taskId,
      taskNumber: String(r.task_number ?? ""),
      sku: rawSku,
      modelHint,
      factoryId: resolved.id,
      factoryName: resolved.name,
      unitCost,
      state,
      openedOn,
      sentOn,
      respondedOn,
      compDate,
      compAmount: compInfo?.total_amount ?? 0,
      compTypes: compInfo ? [...compInfo.by_type.keys()] : [],
      refDate,
      warrantyId: String(r.warranty_id ?? "") || null,
      customerGuid: String(r.customer_guid ?? "") || null,
      warrantySerial: String(r.warranty_serial ?? "") || null,
      productSerial: String(r.product_serial ?? "") || null,
    });
  }

  const globalTimingAcc = newTimingAcc();
  const factoryTimingAcc = new Map<string, TimingAccumulator>();
  const ensureFactoryTiming = (factoryId: string): TimingAccumulator => {
    let acc = factoryTimingAcc.get(factoryId);
    if (!acc) {
      acc = newTimingAcc();
      factoryTimingAcc.set(factoryId, acc);
    }
    return acc;
  };
  const timeline: RecoveryCaseTimelineRow[] = [];

  for (const unitGroup of groupByPhysicalUnit(reqItems)) {
    unitGroup.sort(
      (a, b) =>
        STATE_RANK[b.state] - STATE_RANK[a.state] ||
        b.refDate.localeCompare(a.refDate) ||
        b.taskNumber.localeCompare(a.taskNumber)
    );
    const rep = unitGroup[0];
    const fb = ensureFactory(rep.factoryId, rep.factoryName);
    const mb = ensureModel(fb, rep.sku, rep.modelHint);
    const ft = ensureFactoryTiming(rep.factoryId);

    fb.requested_cases += 1;
    fb.requested_value += rep.unitCost;
    mb.requested_cases += 1;
    mb.requested_value += rep.unitCost;

    // Earliest opened/sent/responded date across this physical unit's cases, latest recovery date
    const openedDates = unitGroup.map((x) => x.openedOn).filter(Boolean).sort();
    const sentDates = unitGroup.map((x) => x.sentOn).filter(Boolean).sort();
    const respondedDates = unitGroup.map((x) => x.respondedOn).filter(Boolean).sort();
    const compDates = unitGroup.map((x) => x.compDate).filter(Boolean).sort();

    const openedOn = openedDates[0] ?? null;
    const sentOn = sentDates[0] ?? null;
    const respondedOn = respondedDates[0] ?? null;
    const recoveredOn = rep.state === "recovered" ? (compDates[compDates.length - 1] ?? null) : null;

    const daysToRecover =
      rep.state === "recovered" ? daysBetweenYmd(openedOn, recoveredOn) : null;
    const daysWaiting =
      rep.state === "waiting" || rep.state === "proposed"
        ? daysBetweenYmd(openedOn, todayYmd)
        : null;
    const daysFromSent =
      rep.state === "recovered"
        ? daysBetweenYmd(sentOn, recoveredOn)
        : rep.state === "waiting" || rep.state === "proposed"
          ? daysBetweenYmd(sentOn, todayYmd)
          : null;
    const daysFromResponded =
      rep.state === "recovered" ? daysBetweenYmd(respondedOn, recoveredOn) : null;

    if (rep.state === "recovered") {
      fb.recovered_cases += 1;
      mb.recovered_cases += 1;
      if (daysToRecover != null) {
        globalTimingAcc.recoveredDays.push(daysToRecover);
        ft.recoveredDays.push(daysToRecover);
      }
      if (daysFromSent != null) {
        globalTimingAcc.fromSentDays.push(daysFromSent);
        ft.fromSentDays.push(daysFromSent);
      }
      if (daysFromResponded != null) {
        globalTimingAcc.fromRespondedDays.push(daysFromResponded);
        ft.fromRespondedDays.push(daysFromResponded);
      }
    } else if (rep.state === "rejected") {
      fb.rejected_cases += 1;
      mb.rejected_cases += 1;
    } else {
      if (rep.state === "proposed") fb.proposed_cases += 1;
      fb.waiting_cases += 1;
      mb.waiting_cases += 1;
      if (daysWaiting != null) {
        globalTimingAcc.waitingDays.push(daysWaiting);
        ft.waitingDays.push(daysWaiting);
        const bucketKey: keyof WaitingAgingBuckets =
          daysWaiting <= 30
            ? "d0_30"
            : daysWaiting <= 60
              ? "d31_60"
              : daysWaiting <= 90
                ? "d61_90"
                : "d90_plus";
        globalTimingAcc.aging[bucketKey] += 1;
        ft.aging[bucketKey] += 1;
      }
    }

    const unitCompAmount = round2(unitGroup.reduce((sum, x) => sum + x.compAmount, 0));
    const unitCompTypes = [
      ...new Set(unitGroup.flatMap((x) => x.compTypes)),
    ] as CompType[];
    const relatedTaskNumbers = unitGroup
      .filter((x) => x.id !== rep.id)
      .sort((a, b) => a.openedOn.localeCompare(b.openedOn) || a.taskNumber.localeCompare(b.taskNumber))
      .map((x) => x.taskNumber)
      .filter(Boolean);

    timeline.push({
      task_id: rep.id,
      task_number: rep.taskNumber,
      repeat_count: unitGroup.length,
      related_task_numbers: relatedTaskNumbers,
      factory_id: rep.factoryId,
      factory_name: rep.factoryName,
      sku: mb.sku,
      product_name: mb.product_name,
      status: rep.state,
      opened_on: openedOn,
      sent_on: sentOn,
      responded_on: respondedOn,
      recovered_on: recoveredOn,
      days_to_recover: daysToRecover,
      days_waiting: daysWaiting,
      days_from_sent: daysFromSent,
      days_from_responded: daysFromResponded,
      comp_types: unitCompTypes,
      recovered_amount: unitCompAmount,
      unit_cost: round2(rep.unitCost),
    });
  }

  timeline.sort((a, b) => {
    const aDays = a.days_to_recover ?? a.days_waiting ?? -1;
    const bDays = b.days_to_recover ?? b.days_waiting ?? -1;
    return (
      (b.opened_on ?? "").localeCompare(a.opened_on ?? "") ||
      bDays - aDays ||
      b.task_number.localeCompare(a.task_number)
    );
  });

  // Finalize factory rows
  const factories: FactoryRecoveryRow[] = [];
  let totReqCases = 0;
  let totReqVal = 0;
  let totRecCases = 0;
  let totWaitCases = 0;
  let totRejCases = 0;
  let totPropCases = 0;
  let totRecAmt = 0;

  for (const fb of factoryBuckets.values()) {
    if (fb.requested_cases === 0 && fb.recovered_amount === 0) continue;
    totReqCases += fb.requested_cases;
    totReqVal += fb.requested_value;
    totRecCases += fb.recovered_cases;
    totWaitCases += fb.waiting_cases;
    totRejCases += fb.rejected_cases;
    totPropCases += fb.proposed_cases;
    totRecAmt += fb.recovered_amount;

    const models: RecoveryModelRow[] = [...fb.models.values()]
      .map((m) => ({
        sku: m.sku,
        product_name: m.product_name,
        requested_cases: m.requested_cases,
        requested_value: round2(m.requested_value),
        recovered_cases: m.recovered_cases,
        waiting_cases: m.waiting_cases,
        rejected_cases: m.rejected_cases,
        recovered_amount: round2(m.recovered_amount),
        recovery_case_pct:
          m.requested_cases > 0 ? round2((m.recovered_cases * 100) / m.requested_cases) : 0,
        recovery_value_pct:
          m.requested_value > 0 ? round2((m.recovered_amount * 100) / m.requested_value) : 0,
        by_type: {
          replacement: {
            cases: m.by_type.replacement.cases,
            amount: round2(m.by_type.replacement.amount),
          },
          spare_parts: {
            cases: m.by_type.spare_parts.cases,
            amount: round2(m.by_type.spare_parts.amount),
          },
          deduce: {
            cases: m.by_type.deduce.cases,
            amount: round2(m.by_type.deduce.amount),
          },
          cost_refund: {
            cases: m.by_type.cost_refund.cases,
            amount: round2(m.by_type.cost_refund.amount),
          },
        },
      }))
      .sort(
        (a, b) =>
          b.recovered_amount - a.recovered_amount ||
          b.requested_cases - a.requested_cases
      );

    factories.push({
      factory_id: fb.factory_id,
      factory_name: fb.factory_name,
      requested_cases: fb.requested_cases,
      requested_value: round2(fb.requested_value),
      recovered_cases: fb.recovered_cases,
      waiting_cases: fb.waiting_cases,
      rejected_cases: fb.rejected_cases,
      proposed_cases: fb.proposed_cases,
      recovered_amount: round2(fb.recovered_amount),
      recovery_case_pct:
        fb.requested_cases > 0
          ? round2((fb.recovered_cases * 100) / fb.requested_cases)
          : 0,
      recovery_value_pct:
        fb.requested_value > 0
          ? round2((fb.recovered_amount * 100) / fb.requested_value)
          : 0,
      timing: finalizeTiming(factoryTimingAcc.get(fb.factory_id) ?? newTimingAcc()),
      by_type: {
        replacement: {
          cases: fb.by_type.replacement.cases,
          batches: fb.by_type.replacement.batches,
          amount: round2(fb.by_type.replacement.amount),
        },
        spare_parts: {
          cases: fb.by_type.spare_parts.cases,
          batches: fb.by_type.spare_parts.batches,
          amount: round2(fb.by_type.spare_parts.amount),
        },
        deduce: {
          cases: fb.by_type.deduce.cases,
          batches: fb.by_type.deduce.batches,
          amount: round2(fb.by_type.deduce.amount),
        },
        cost_refund: {
          cases: fb.by_type.cost_refund.cases,
          batches: fb.by_type.cost_refund.batches,
          amount: round2(fb.by_type.cost_refund.amount),
        },
      },
      models,
      batches: fb.batches,
    });
  }

  factories.sort(
    (a, b) =>
      b.recovered_amount - a.recovered_amount ||
      b.requested_cases - a.requested_cases
  );

  const byType: CompTypeBreakdownItem[] = COMP_TYPE_ORDER.map((ct) => {
    const item = globalByType[ct];
    return {
      comp_type: ct,
      batch_count: item.batches,
      task_count: item.cases,
      amount: round2(item.amount),
      share_pct: totRecAmt > 0 ? round2((item.amount * 100) / totRecAmt) : 0,
    };
  });

  return {
    range,
    as_of_date: todayYmd,
    totals: {
      requested_cases: totReqCases,
      requested_value: round2(totReqVal),
      recovered_cases: totRecCases,
      waiting_cases: totWaitCases,
      rejected_cases: totRejCases,
      proposed_cases: totPropCases,
      recovered_amount: round2(totRecAmt),
      recovery_case_pct: totReqCases > 0 ? round2((totRecCases * 100) / totReqCases) : 0,
      recovery_value_pct: totReqVal > 0 ? round2((totRecAmt * 100) / totReqVal) : 0,
      batch_count: totalBatches,
    },
    timing: finalizeTiming(globalTimingAcc),
    by_type: byType,
    factories,
    timeline,
  };
}
