import { getDb } from "../db";
import type { CompType } from "@/types/dashboard";

export type RejectionReasonTag =
  | "evidence_missing"
  | "out_of_warranty"
  | "user_error"
  | "disputed_defect"
  | "other";

export type FollowUpChannel = "wechat" | "email" | "line" | "portal" | "call" | "other";

export type FollowUpOutcome =
  | "reminded"
  | "sent_evidence"
  | "negotiated"
  | "escalated"
  | "factory_promised";

export interface DecisionHistoryEntry {
  id: number;
  task_id: string;
  task_number: string;
  factory_id: string;
  round_no: number;
  actor: "factory" | "team";
  action: "proposed" | "rejected" | "returned" | "confirmed";
  decision: "approved" | "rejected" | null;
  comp_type: CompType | null;
  amount: number | null;
  note: string | null;
  reason: string | null;
  reason_tag: RejectionReasonTag | null;
  created_at: string;
}

export interface FollowUpEntry {
  id: number;
  task_id: string;
  task_number: string;
  factory_id: string;
  channel: FollowUpChannel;
  outcome: FollowUpOutcome | null;
  note: string | null;
  logged_by: string | null;
  followed_up_at: string;
}

export interface ClaimRequestEntry {
  task_id: string;
  task_number: string;
  factory_id: string | null;
  requested_comp_type: CompType | null;
  requested_amount: number | null;
  handled_by: string | null;
  note: string | null;
  updated_at: string;
}

const VALID_COMP_TYPES = new Set<CompType>([
  "replacement",
  "spare_parts",
  "deduce",
  "cost_refund",
]);

const VALID_REASON_TAGS = new Set<RejectionReasonTag>([
  "evidence_missing",
  "out_of_warranty",
  "user_error",
  "disputed_defect",
  "other",
]);

const VALID_CHANNELS = new Set<FollowUpChannel>([
  "wechat",
  "email",
  "line",
  "portal",
  "call",
  "other",
]);

const VALID_OUTCOMES = new Set<FollowUpOutcome>([
  "reminded",
  "sent_evidence",
  "negotiated",
  "escalated",
  "factory_promised",
]);

export function classifyRejectionReason(
  reason: string | null | undefined,
  explicitTag?: string | null
): RejectionReasonTag {
  if (explicitTag && VALID_REASON_TAGS.has(explicitTag as RejectionReasonTag)) {
    return explicitTag as RejectionReasonTag;
  }
  const text = (reason ?? "").toLowerCase();
  if (!text.trim()) return "other";
  if (
    /video|photo|pic|image|evidence|proof|serial|s\/n|sn\b|คลิป|วิดีโอ|รูป|หลักฐาน|ไม่ชัด|ไม่ครบ|ซีเรียล/.test(
      text
    )
  ) {
    return "evidence_missing";
  }
  if (/warranty|expired|over\s*1\s*year|out of|ประกัน|หมดอายุ|เกินกำหนด/.test(text)) {
    return "out_of_warranty";
  }
  if (
    /user|customer|misuse|drop|water|liquid|physical|damage|man-?made|ลูกค้า|ตก|น้ำ|ใช้งานผิด|แตก|หัก/.test(
      text
    )
  ) {
    return "user_error";
  }
  if (
    /normal|no fault|nff|working|not defect|cannot reproduce|test ok|ปกติ|ไม่พบอาการ|ไม่เสีย|ปฏิเสธอาการ/.test(
      text
    )
  ) {
    return "disputed_defect";
  }
  return "other";
}

/** Rank compensation types from lowest to highest value tier for upgrade detection. */
export function compTypeRank(t: string | null | undefined): number {
  if (t === "spare_parts") return 1;
  if (t === "deduce") return 2;
  if (t === "cost_refund") return 3;
  if (t === "replacement") return 4;
  return 0;
}

const SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS factory_decision_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL,
    task_number TEXT NOT NULL,
    factory_id TEXT NOT NULL,
    round_no INTEGER NOT NULL DEFAULT 1,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    decision TEXT,
    comp_type TEXT,
    amount REAL,
    note TEXT,
    reason TEXT,
    reason_tag TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_fdh_task_id ON factory_decision_history(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_fdh_factory_id ON factory_decision_history(factory_id)`,
  `CREATE TABLE IF NOT EXISTS factory_claim_requests (
    task_id TEXT PRIMARY KEY,
    task_number TEXT NOT NULL,
    factory_id TEXT,
    requested_comp_type TEXT,
    requested_amount REAL,
    handled_by TEXT,
    note TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS factory_follow_ups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL,
    task_number TEXT NOT NULL,
    factory_id TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'wechat',
    outcome TEXT,
    note TEXT,
    logged_by TEXT,
    followed_up_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ffu_task_id ON factory_follow_ups(task_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ffu_factory_id ON factory_follow_ups(factory_id)`,
];

let ready = false;
let backfilled = false;

export async function ensureNegotiationTables(): Promise<void> {
  const db = getDb();
  if (!ready) {
    for (const sql of SCHEMA_SQL) {
      await db.execute(sql);
    }
    ready = true;
  }
  if (!backfilled) {
    backfilled = true;
    // Seed Round 1 baseline for any existing factory_portal_decisions rows that pre-date the history table
    try {
      await db.execute(`
        INSERT INTO factory_decision_history (
          task_id, task_number, factory_id, round_no, actor, action,
          decision, comp_type, amount, note, reason, reason_tag, created_at
        )
        SELECT
          d.task_id,
          d.task_number,
          d.factory_id,
          1,
          'factory',
          CASE WHEN d.decision = 'rejected' THEN 'rejected' ELSE 'proposed' END,
          d.decision,
          d.comp_type,
          d.amount,
          d.note,
          d.reason,
          NULL,
          COALESCE(d.submitted_at, d.updated_at, datetime('now'))
        FROM factory_portal_decisions d
        WHERE NOT EXISTS (
          SELECT 1 FROM factory_decision_history h WHERE h.task_id = d.task_id
        )
      `);
    } catch {
      // factory_portal_decisions might not exist on a brand new DB yet — safe to skip
    }
  }
}

export async function recordDecisionHistory(input: {
  taskId: string;
  taskNumber: string;
  factoryId: string;
  actor: "factory" | "team";
  action: "proposed" | "rejected" | "returned" | "confirmed";
  decision?: "approved" | "rejected" | null;
  compType?: string | null;
  amount?: number | null;
  note?: string | null;
  reason?: string | null;
  reasonTag?: string | null;
  createdAt?: string;
}): Promise<void> {
  await ensureNegotiationTables();
  const db = getDb();

  const lastRes = await db.execute({
    sql: `SELECT COALESCE(MAX(round_no), 0) AS max_round, COUNT(*) AS cnt
          FROM factory_decision_history
          WHERE task_id = ?`,
    args: [input.taskId],
  });
  const lastRow = lastRes.rows[0] as Record<string, unknown> | undefined;
  const maxRound = Number(lastRow?.max_round ?? 0);
  const count = Number(lastRow?.cnt ?? 0);

  // Factory submissions start Round 1 (or increment round_no after prior rounds);
  // team actions (returned / confirmed) stay on the active round.
  const roundNo =
    input.actor === "factory"
      ? count === 0
        ? 1
        : maxRound + 1
      : Math.max(1, maxRound);

  const validComp =
    input.compType && VALID_COMP_TYPES.has(input.compType as CompType)
      ? input.compType
      : null;
  const validTag =
    input.reasonTag && VALID_REASON_TAGS.has(input.reasonTag as RejectionReasonTag)
      ? input.reasonTag
      : input.decision === "rejected" || input.action === "rejected"
        ? classifyRejectionReason(input.reason)
        : null;

  await db.execute({
    sql: `INSERT INTO factory_decision_history (
            task_id, task_number, factory_id, round_no, actor, action,
            decision, comp_type, amount, note, reason, reason_tag, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      input.taskId,
      input.taskNumber,
      input.factoryId,
      roundNo,
      input.actor,
      input.action,
      input.decision ?? null,
      validComp,
      input.amount ?? null,
      input.note?.trim() || null,
      input.reason?.trim() || null,
      validTag,
      input.createdAt ?? new Date().toISOString(),
    ],
  });
}

export async function addFollowUp(input: {
  taskId: string;
  taskNumber: string;
  factoryId: string;
  channel?: string;
  outcome?: string | null;
  note?: string | null;
  loggedBy?: string | null;
}): Promise<FollowUpEntry> {
  await ensureNegotiationTables();
  const db = getDb();
  const channel: FollowUpChannel =
    input.channel && VALID_CHANNELS.has(input.channel as FollowUpChannel)
      ? (input.channel as FollowUpChannel)
      : "wechat";
  const outcome: FollowUpOutcome | null =
    input.outcome && VALID_OUTCOMES.has(input.outcome as FollowUpOutcome)
      ? (input.outcome as FollowUpOutcome)
      : null;
  const now = new Date().toISOString();
  const res = await db.execute({
    sql: `INSERT INTO factory_follow_ups (
            task_id, task_number, factory_id, channel, outcome, note, logged_by, followed_up_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      input.taskId,
      input.taskNumber,
      input.factoryId,
      channel,
      outcome,
      input.note?.trim() || null,
      input.loggedBy?.trim() || null,
      now,
    ],
  });
  return {
    id: Number(res.lastInsertRowid ?? 0),
    task_id: input.taskId,
    task_number: input.taskNumber,
    factory_id: input.factoryId,
    channel,
    outcome,
    note: input.note?.trim() || null,
    logged_by: input.loggedBy?.trim() || null,
    followed_up_at: now,
  };
}

export async function upsertClaimRequest(input: {
  taskId: string;
  taskNumber: string;
  factoryId?: string | null;
  requestedCompType?: string | null;
  requestedAmount?: number | null;
  handledBy?: string | null;
  note?: string | null;
}): Promise<ClaimRequestEntry> {
  await ensureNegotiationTables();
  const db = getDb();
  const compType: CompType | null =
    input.requestedCompType && VALID_COMP_TYPES.has(input.requestedCompType as CompType)
      ? (input.requestedCompType as CompType)
      : null;
  const amount =
    input.requestedAmount != null && Number.isFinite(Number(input.requestedAmount))
      ? Math.max(0, Number(input.requestedAmount))
      : null;
  const now = new Date().toISOString();

  await db.execute({
    sql: `INSERT INTO factory_claim_requests (
            task_id, task_number, factory_id, requested_comp_type, requested_amount,
            handled_by, note, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(task_id) DO UPDATE SET
            task_number = excluded.task_number,
            factory_id = COALESCE(excluded.factory_id, factory_claim_requests.factory_id),
            requested_comp_type = excluded.requested_comp_type,
            requested_amount = excluded.requested_amount,
            handled_by = excluded.handled_by,
            note = excluded.note,
            updated_at = excluded.updated_at`,
    args: [
      input.taskId,
      input.taskNumber,
      input.factoryId ?? null,
      compType,
      amount,
      input.handledBy?.trim() || null,
      input.note?.trim() || null,
      now,
    ],
  });

  return {
    task_id: input.taskId,
    task_number: input.taskNumber,
    factory_id: input.factoryId ?? null,
    requested_comp_type: compType,
    requested_amount: amount,
    handled_by: input.handledBy?.trim() || null,
    note: input.note?.trim() || null,
    updated_at: now,
  };
}

function parseHistoryRow(r: Record<string, unknown>): DecisionHistoryEntry {
  const ct = r.comp_type != null ? String(r.comp_type) : null;
  const rt = r.reason_tag != null ? String(r.reason_tag) : null;
  return {
    id: Number(r.id ?? 0),
    task_id: String(r.task_id ?? ""),
    task_number: String(r.task_number ?? ""),
    factory_id: String(r.factory_id ?? ""),
    round_no: Number(r.round_no ?? 1),
    actor: String(r.actor) === "team" ? "team" : "factory",
    action: (["proposed", "rejected", "returned", "confirmed"].includes(String(r.action))
      ? String(r.action)
      : "proposed") as DecisionHistoryEntry["action"],
    decision:
      String(r.decision) === "approved"
        ? "approved"
        : String(r.decision) === "rejected"
          ? "rejected"
          : null,
    comp_type: ct && VALID_COMP_TYPES.has(ct as CompType) ? (ct as CompType) : null,
    amount: r.amount != null ? Number(r.amount) : null,
    note: r.note != null ? String(r.note) : null,
    reason: r.reason != null ? String(r.reason) : null,
    reason_tag:
      rt && VALID_REASON_TAGS.has(rt as RejectionReasonTag)
        ? (rt as RejectionReasonTag)
        : null,
    created_at: String(r.created_at ?? ""),
  };
}

function parseFollowUpRow(r: Record<string, unknown>): FollowUpEntry {
  const ch = String(r.channel ?? "wechat");
  const oc = r.outcome != null ? String(r.outcome) : null;
  return {
    id: Number(r.id ?? 0),
    task_id: String(r.task_id ?? ""),
    task_number: String(r.task_number ?? ""),
    factory_id: String(r.factory_id ?? ""),
    channel: VALID_CHANNELS.has(ch as FollowUpChannel) ? (ch as FollowUpChannel) : "other",
    outcome:
      oc && VALID_OUTCOMES.has(oc as FollowUpOutcome) ? (oc as FollowUpOutcome) : null,
    note: r.note != null ? String(r.note) : null,
    logged_by: r.logged_by != null ? String(r.logged_by) : null,
    followed_up_at: String(r.followed_up_at ?? ""),
  };
}

function parseClaimRequestRow(r: Record<string, unknown>): ClaimRequestEntry {
  const ct = r.requested_comp_type != null ? String(r.requested_comp_type) : null;
  return {
    task_id: String(r.task_id ?? ""),
    task_number: String(r.task_number ?? ""),
    factory_id: r.factory_id != null ? String(r.factory_id) : null,
    requested_comp_type:
      ct && VALID_COMP_TYPES.has(ct as CompType) ? (ct as CompType) : null,
    requested_amount:
      r.requested_amount != null ? Number(r.requested_amount) : null,
    handled_by: r.handled_by != null ? String(r.handled_by) : null,
    note: r.note != null ? String(r.note) : null,
    updated_at: String(r.updated_at ?? ""),
  };
}

export async function getCaseNegotiationLog(taskId: string): Promise<{
  history: DecisionHistoryEntry[];
  follow_ups: FollowUpEntry[];
  request: ClaimRequestEntry | null;
}> {
  await ensureNegotiationTables();
  const db = getDb();
  const [histRes, fuRes, reqRes] = await Promise.all([
    db.execute({
      sql: `SELECT * FROM factory_decision_history WHERE task_id = ? ORDER BY created_at ASC, id ASC`,
      args: [taskId],
    }),
    db.execute({
      sql: `SELECT * FROM factory_follow_ups WHERE task_id = ? ORDER BY followed_up_at DESC, id DESC`,
      args: [taskId],
    }),
    db.execute({
      sql: `SELECT * FROM factory_claim_requests WHERE task_id = ?`,
      args: [taskId],
    }),
  ]);
  return {
    history: histRes.rows.map((r) => parseHistoryRow(r as Record<string, unknown>)),
    follow_ups: fuRes.rows.map((r) => parseFollowUpRow(r as Record<string, unknown>)),
    request: reqRes.rows[0]
      ? parseClaimRequestRow(reqRes.rows[0] as Record<string, unknown>)
      : null,
  };
}

export async function loadAllNegotiationData(): Promise<{
  historyByTask: Map<string, DecisionHistoryEntry[]>;
  followUpsByTask: Map<string, FollowUpEntry[]>;
  requestByTask: Map<string, ClaimRequestEntry>;
}> {
  await ensureNegotiationTables();
  const db = getDb();
  const [histRes, fuRes, reqRes] = await Promise.all([
    db.execute(`SELECT * FROM factory_decision_history ORDER BY created_at ASC, id ASC`),
    db.execute(`SELECT * FROM factory_follow_ups ORDER BY followed_up_at ASC, id ASC`),
    db.execute(`SELECT * FROM factory_claim_requests`),
  ]);

  const historyByTask = new Map<string, DecisionHistoryEntry[]>();
  for (const raw of histRes.rows) {
    const entry = parseHistoryRow(raw as Record<string, unknown>);
    const list = historyByTask.get(entry.task_id);
    if (list) list.push(entry);
    else historyByTask.set(entry.task_id, [entry]);
  }

  const followUpsByTask = new Map<string, FollowUpEntry[]>();
  for (const raw of fuRes.rows) {
    const entry = parseFollowUpRow(raw as Record<string, unknown>);
    const list = followUpsByTask.get(entry.task_id);
    if (list) list.push(entry);
    else followUpsByTask.set(entry.task_id, [entry]);
  }

  const requestByTask = new Map<string, ClaimRequestEntry>();
  for (const raw of reqRes.rows) {
    const entry = parseClaimRequestRow(raw as Record<string, unknown>);
    requestByTask.set(entry.task_id, entry);
  }

  return { historyByTask, followUpsByTask, requestByTask };
}
