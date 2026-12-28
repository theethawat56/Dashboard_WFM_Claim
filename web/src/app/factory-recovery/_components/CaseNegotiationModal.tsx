"use client";

import { useCallback, useEffect, useState } from "react";
import { X, MessageSquarePlus, Target, History, CheckCircle2 } from "lucide-react";
import {
  COMP_TYPE_META,
  COMP_TYPE_ORDER,
  type RecoveryCaseTimelineRow,
} from "@/types/factoryRecovery";
import type { CompType } from "@/types/dashboard";

type DecisionHistoryItem = {
  id: number;
  round_no: number;
  actor: "factory" | "team";
  action: "proposed" | "rejected" | "returned" | "confirmed";
  decision: "approved" | "rejected" | null;
  comp_type: CompType | null;
  amount: number | null;
  note: string | null;
  reason: string | null;
  reason_tag: string | null;
  created_at: string;
};

type FollowUpItem = {
  id: number;
  channel: string;
  outcome: string | null;
  note: string | null;
  logged_by: string | null;
  followed_up_at: string;
};

type ClaimRequestItem = {
  requested_comp_type: CompType | null;
  requested_amount: number | null;
  handled_by: string | null;
  note: string | null;
  updated_at: string;
};

const CHANNELS = [
  { id: "wechat", label: "WeChat" },
  { id: "email", label: "Email" },
  { id: "line", label: "LINE" },
  { id: "portal", label: "Portal" },
  { id: "call", label: "โทร" },
  { id: "other", label: "อื่นๆ" },
];

const OUTCOMES = [
  { id: "reminded", label: "ทักตามสถานะ" },
  { id: "sent_evidence", label: "ส่งหลักฐาน / วิดีโอเพิ่ม" },
  { id: "negotiated", label: "ต่อรองขอเพิ่มมูลค่า / เปลี่ยนประเภท" },
  { id: "factory_promised", label: "โรงงานรับปากวันคืน" },
  { id: "escalated", label: "ยกระดับ / Escalate" },
];

const OUTCOME_LABEL: Record<string, string> = Object.fromEntries(
  OUTCOMES.map((o) => [o.id, o.label])
);

const ACTION_LABEL: Record<string, { text: string; tone: string }> = {
  proposed: { text: "โรงงานเสนอชดเชย", tone: "bg-blue-50 text-blue-700 border-blue-200" },
  rejected: { text: "โรงงานปฏิเสธ", tone: "bg-rose-50 text-rose-700 border-rose-200" },
  returned: { text: "ทีมเราตีกลับ / ต่อรอง", tone: "bg-amber-50 text-amber-800 border-amber-200" },
  confirmed: { text: "ทีมเรายืนยันปิดเคส", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
};

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString("th-TH", {
    timeZone: "Asia/Bangkok",
    year: "2-digit",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CaseNegotiationModal({
  row,
  onClose,
  onUpdated,
}: {
  row: RecoveryCaseTimelineRow;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [history, setHistory] = useState<DecisionHistoryItem[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  // Follow-up form
  const [channel, setChannel] = useState("wechat");
  const [outcome, setOutcome] = useState("reminded");
  const [fuNote, setFuNote] = useState("");
  const [loggedBy, setLoggedBy] = useState(row.handled_by ?? "");
  const [savingFu, setSavingFu] = useState(false);

  // Target claim form
  const [reqCompType, setReqCompType] = useState<string>(
    row.requested_comp_type ?? "replacement"
  );
  const [reqAmount, setReqAmount] = useState<string>(
    row.requested_amount != null
      ? String(row.requested_amount)
      : row.unit_cost > 0
        ? String(Math.round(row.unit_cost))
        : ""
  );
  const [handledBy, setHandledBy] = useState(row.handled_by ?? "");
  const [reqNote, setReqNote] = useState("");
  const [savingReq, setSavingReq] = useState(false);

  const loadLog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/dashboard/factory-recovery/case-log?taskId=${encodeURIComponent(row.task_id)}`
      );
      const body = (await res.json()) as {
        history?: DecisionHistoryItem[];
        follow_ups?: FollowUpItem[];
        request?: ClaimRequestItem | null;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error ?? "โหลดประวัติไม่สำเร็จ");
      setHistory(body.history ?? []);
      setFollowUps(body.follow_ups ?? []);
      if (body.request) {
        if (body.request.requested_comp_type) setReqCompType(body.request.requested_comp_type);
        if (body.request.requested_amount != null) {
          setReqAmount(String(body.request.requested_amount));
        }
        if (body.request.handled_by) {
          setHandledBy(body.request.handled_by);
          setLoggedBy((prev) => prev || body.request?.handled_by || "");
        }
        setReqNote(body.request.note ?? "");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "โหลดประวัติไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [row.task_id]);

  useEffect(() => {
    void loadLog();
  }, [loadLog]);

  async function submitFollowUp(e: React.FormEvent) {
    e.preventDefault();
    setSavingFu(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/dashboard/factory-recovery/follow-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId: row.task_id,
          taskNumber: row.task_number,
          factoryId: row.factory_id,
          channel,
          outcome,
          note: fuNote.trim() || null,
          loggedBy: loggedBy.trim() || null,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "บันทึกการตามงานไม่สำเร็จ");
      setFuNote("");
      setSavedMsg("บันทึกการตามงานแล้ว");
      await loadLog();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกการตามงานไม่สำเร็จ");
    } finally {
      setSavingFu(false);
    }
  }

  async function submitClaimRequest(e: React.FormEvent) {
    e.preventDefault();
    setSavingReq(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/dashboard/factory-recovery/claim-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId: row.task_id,
          taskNumber: row.task_number,
          factoryId: row.factory_id,
          requestedCompType: reqCompType || null,
          requestedAmount: reqAmount.trim() ? Number(reqAmount) : null,
          handledBy: handledBy.trim() || null,
          note: reqNote.trim() || null,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "บันทึกเป้าหมายไม่สำเร็จ");
      setSavedMsg("บันทึกเป้าหมายการขอเคลมแล้ว");
      await loadLog();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกเป้าหมายไม่สำเร็จ");
    } finally {
      setSavingReq(false);
    }
  }

  // Merge history + followUps into one chronological audit feed
  const auditItems = [
    ...history.map((h) => ({
      kind: "decision" as const,
      ts: h.created_at,
      key: `h-${h.id}`,
      data: h,
    })),
    ...followUps.map((f) => ({
      kind: "followup" as const,
      ts: f.followed_up_at,
      key: `f-${f.id}`,
      data: f,
    })),
  ].sort((a, b) => b.ts.localeCompare(a.ts));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-bold text-slate-900">
                {row.task_number}
              </span>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                {row.sku || "—"}
              </span>
              {row.unit_cost > 0 && (
                <span className="text-xs text-slate-500">
                  ต้นทุน ฿{Math.round(row.unit_cost).toLocaleString("th-TH")}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {row.factory_name} · {row.product_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
          {savedMsg && (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {savedMsg}
            </div>
          )}

          {/* Section A: Log Follow-Up */}
          <form
            onSubmit={submitFollowUp}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
          >
            <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <MessageSquarePlus className="h-4 w-4 text-teal-600" />
              บันทึกการตามงาน / คุยกับโรงงาน
            </div>

            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {CHANNELS.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setChannel(ch.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    channel === ch.id
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {ch.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-slate-400"
              >
                {OUTCOMES.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={loggedBy}
                onChange={(e) => setLoggedBy(e.target.value)}
                placeholder="ผู้ตามงาน (เช่น ชื่อเล่น)"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-slate-400"
              />
            </div>

            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={fuNote}
                onChange={(e) => setFuNote(e.target.value)}
                placeholder="สรุปสิ่งที่คุย / โรงงานตอบว่าอะไร..."
                className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-slate-400"
              />
              <button
                type="submit"
                disabled={savingFu}
                className="rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {savingFu ? "กำลังบันทึก..." : "บันทึกการตาม"}
              </button>
            </div>
          </form>

          {/* Section B: Target Claim Request */}
          <form
            onSubmit={submitClaimRequest}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Target className="h-4 w-4 text-blue-600" />
              เป้าหมายสิ่งที่เราขอจากโรงงาน (ใช้วัดเทียบกับสิ่งที่ได้จริง)
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={reqCompType}
                onChange={(e) => setReqCompType(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-slate-400"
              >
                {COMP_TYPE_ORDER.map((ct) => (
                  <option key={ct} value={ct}>
                    ขอ: {COMP_TYPE_META[ct].label}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                step="any"
                value={reqAmount}
                onChange={(e) => setReqAmount(e.target.value)}
                placeholder="มูลค่าที่ขอ (บาท)"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-slate-400"
              />
              <input
                type="text"
                value={handledBy}
                onChange={(e) => setHandledBy(e.target.value)}
                placeholder="ผู้รับผิดชอบเคส"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-slate-400"
              />
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={reqNote}
                onChange={(e) => setReqNote(e.target.value)}
                placeholder="เงื่อนไข / เป้าหมายเพิ่มเติม (ไม่บังคับ)"
                className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-slate-400"
              />
              <button
                type="submit"
                disabled={savingReq}
                className="rounded-lg border border-slate-300 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingReq ? "กำลังบันทึก..." : "บันทึกเป้าหมาย"}
              </button>
            </div>
          </form>

          {/* Section C: Negotiation & Follow-up Audit Trail */}
          <div>
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <History className="h-4 w-4 text-slate-500" />
              ประวัติการต่อรองและตามงาน ({auditItems.length})
            </div>

            {loading ? (
              <p className="py-4 text-center text-xs text-slate-400">กำลังโหลด...</p>
            ) : auditItems.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                ยังไม่มีบันทึกการตามงานหรือรอบการต่อรองสำหรับเคสนี้
              </p>
            ) : (
              <div className="space-y-2">
                {auditItems.map((item) => {
                  if (item.kind === "followup") {
                    const f = item.data;
                    return (
                      <div
                        key={item.key}
                        className="rounded-xl border border-teal-100 bg-teal-50/40 px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded border border-teal-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase text-teal-700">
                              {f.channel}
                            </span>
                            <span className="font-medium text-slate-800">
                              {f.outcome ? OUTCOME_LABEL[f.outcome] ?? f.outcome : "ตามงาน"}
                            </span>
                            {f.logged_by && (
                              <span className="text-[11px] text-slate-500">
                                โดย {f.logged_by}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400">
                            {fmtDateTime(f.followed_up_at)}
                          </span>
                        </div>
                        {f.note && <p className="mt-1 text-slate-600">{f.note}</p>}
                      </div>
                    );
                  }
                  const h = item.data;
                  const meta = ACTION_LABEL[h.action] ?? {
                    text: h.action,
                    tone: "bg-slate-100 text-slate-700 border-slate-200",
                  };
                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            รอบ {h.round_no}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${meta.tone}`}
                          >
                            {meta.text}
                          </span>
                          {h.comp_type && (
                            <span className="font-medium text-slate-800">
                              {COMP_TYPE_META[h.comp_type]?.label ?? h.comp_type}
                              {h.amount != null
                                ? ` · ฿${Math.round(h.amount).toLocaleString("th-TH")}`
                                : ""}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {fmtDateTime(h.created_at)}
                        </span>
                      </div>
                      {h.reason && (
                        <p className="mt-1 text-rose-700">เหตุผล: {h.reason}</p>
                      )}
                      {h.note && <p className="mt-1 text-slate-600">{h.note}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
