"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CaseMedia, type CaseMediaFile } from "@/components/CaseMedia";
import { COMP_TYPES, type CaseStatus, type CompType } from "@/lib/compensation";

export type BoardCase = {
  id: string;
  taskNumber: string;
  sku: string;
  model: string;
  serial: string;
  symptom: string;
  openedOn: string | null;
  daysInWarranty: number | null;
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
  files: CaseMediaFile[];
};

const STATUS_LABEL: Record<CaseStatus, string> = {
  waiting: "Needs your decision",
  returned: "Sent back — please choose again",
  proposed: "Submitted — waiting for our review",
  rejected: "Rejection submitted — waiting for our review",
  confirmed: "Confirmed",
  recorded: "Recorded",
};

function when(value: string | null): string {
  if (!value) return "—";
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16);
  return date.toLocaleString("en-GB", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
}

function isHistory(row: BoardCase): boolean {
  return row.status === "confirmed" || row.status === "recorded" || row.recordedAt != null;
}

function money(amount: number | null): string {
  if (amount == null) return "—";
  return `${amount.toLocaleString("en-US")} THB`;
}

function compLabel(value: string | null): string {
  return COMP_TYPES.find((item) => item.value === value)?.label ?? value ?? "—";
}

const THAI = /[\u0E00-\u0E7F]/;

function byNewest(a: BoardCase, b: BoardCase): number {
  if (a.openedOn !== b.openedOn) {
    if (!a.openedOn) return 1;
    if (!b.openedOn) return -1;
    return b.openedOn.localeCompare(a.openedOn);
  }
  return b.taskNumber.localeCompare(a.taskNumber);
}

function historyStamp(row: BoardCase): string {
  return row.recordedAt || row.updatedAt || row.submittedAt || row.openedOn || "";
}

function matchesSearch(row: BoardCase, needle: string): boolean {
  return [row.taskNumber, row.serial, row.model, row.sku, ...row.relatedCaseNumbers].some((value) =>
    value.toLowerCase().includes(needle)
  );
}

export function CaseBoard({
  token,
  factoryName,
  cases,
  mediaUnavailable,
}: {
  token: string;
  factoryName: string;
  cases: BoardCase[];
  mediaUnavailable: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(cases);
  const [translating, setTranslating] = useState(false);
  const tried = useRef(new Set<string>());
  const [openId, setOpenId] = useState<string | null>(
    cases
      .filter((row) => row.status === "waiting" || row.status === "returned")
      .sort(byNewest)[0]?.id ?? null
  );
  const [decision, setDecision] = useState<"approved" | "rejected">("approved");
  const [compType, setCompType] = useState<CompType>("cost_refund");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const visible = needle ? rows.filter((row) => matchesSearch(row, needle)) : rows;
    return {
      visible,
      open: visible.filter((row) => !isHistory(row) && (row.status === "waiting" || row.status === "returned")).sort(byNewest),
      review: visible.filter((row) => !isHistory(row) && (row.status === "proposed" || row.status === "rejected")).sort(byNewest),
      history: visible.filter((row) => isHistory(row)).sort((a, b) => historyStamp(b).localeCompare(historyStamp(a)) || byNewest(a, b)),
    };
  }, [rows, query]);

  useEffect(() => {
    setRows(cases);
  }, [cases]);

  useEffect(() => {
    function focusLinkedCase() {
      const taskId = decodeURIComponent(window.location.hash.replace(/^#case-/, ""));
      if (!window.location.hash.startsWith("#case-") || !taskId) return;
      const row = rows.find((item) => item.id === taskId);
      if (row && (row.status === "waiting" || row.status === "returned")) setOpenId(row.id);
      const element = document.getElementById(`case-${taskId}`);
      if (!element) return;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.classList.add("ring-2", "ring-slate-900");
      window.setTimeout(() => element.classList.remove("ring-2", "ring-slate-900"), 1800);
    }
    focusLinkedCase();
    window.addEventListener("hashchange", focusLinkedCase);
    return () => window.removeEventListener("hashchange", focusLinkedCase);
  }, [rows]);

  useEffect(() => {
    const pending = [...new Set(rows.map((row) => row.symptom).filter((text) => THAI.test(text) && !tried.current.has(text)))].slice(0, 24);
    if (pending.length === 0) return;
    let cancel = false;
    setTranslating(true);
    void fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, texts: pending }),
    })
      .then(async (response) => {
        const body = response.ok
          ? ((await response.json()) as { translations?: Record<string, string> })
          : {};
        if (cancel) return;
        const translations = body.translations ?? {};
        for (const text of pending) {
          const next = translations[text];
          if (!next || next === text || THAI.test(next)) tried.current.add(text);
        }
        setRows((current) =>
          current.map((row) => {
            const next = translations[row.symptom];
            if (!next || next === row.symptom || THAI.test(next)) return row;
            return { ...row, symptom: next };
          })
        );
      })
      .catch(() => {
        for (const text of pending) tried.current.add(text);
      })
      .finally(() => {
        if (!cancel) setTranslating(false);
      });
    return () => {
      cancel = true;
    };
  }, [rows, token]);

  async function submit(row: BoardCase) {
    setError(null);
    const payload: Record<string, unknown> = { token, taskId: row.id, decision };
    if (decision === "approved") {
      const parsed = Number(amount);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError("Enter an amount greater than 0 THB. Free parts and replacement units still need a value.");
        return;
      }
      payload.compType = compType;
      payload.amount = parsed;
      payload.note = note.trim();
    } else if (reason.trim().length < 5) {
      setError("Enter a reason of at least 5 characters.");
      return;
    } else {
      payload.reason = reason.trim();
    }

    setSaving(true);
    try {
      const response = await fetch("/api/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Could not save this decision.");
        return;
      }
      setAmount("");
      setNote("");
      setReason("");
      router.refresh();
    } catch {
      setError("Could not save this decision.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-slate-500">Warranty claim portal</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-950">{factoryName}</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Cases still inside the 365-day warranty are waiting for a decision. Every job already recorded for your
            company stays below with its approval history. Amounts are in Thai baht. Videos and photos from this case
            are listed on the case.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/f/${token}/pos`}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
          >
            Approved POs
          </a>
          <a
            href={`/f/${token}/rates`}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
          >
            Claim rates
          </a>
          <a
            href={`/f/${token}/export`}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
          >
            Export Excel
          </a>
        </div>
      </header>

      <dl className="mt-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Needs your decision" value={groups.open.length} />
        <Stat label="Waiting for our review" value={groups.review.length} />
        <Stat label="Approval history" value={groups.history.length} />
      </dl>

      <label className="mt-6 block text-sm text-slate-700">
        Find a case
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Case number, serial number, or model"
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-950"
        />
      </label>
      {query.trim() && (
        <p className="mt-2 text-sm text-slate-500">
          {groups.visible.length.toLocaleString("en-US")} of {rows.length.toLocaleString("en-US")} cases
        </p>
      )}

      {translating && (
        <p className="mt-4 text-sm text-slate-500">Translating the remaining defect descriptions into English.</p>
      )}

      {rows.length === 0 && (
        <p className="mt-8 rounded-lg border border-slate-200 bg-white px-4 py-6 text-sm text-slate-600">
          No cases are waiting for {factoryName} this year.
        </p>
      )}
      {rows.length > 0 && groups.visible.length === 0 && (
        <p className="mt-8 rounded-lg border border-slate-200 bg-white px-4 py-6 text-sm text-slate-600">
          No cases match that search.
        </p>
      )}

      <CaseGroup title="Needs your decision" rows={groups.open} render={(row) => card(row)} />
      <CaseGroup title="Waiting for our review" rows={groups.review} render={(row) => card(row)} />
      <CaseGroup title="Approval history" rows={groups.history} render={(row) => card(row)} />
    </div>
  );

  function card(row: BoardCase) {
    return (
          <article id={`case-${row.id}`} key={row.id} className="scroll-mt-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-slate-950">{row.taskNumber}</h2>
                <p className="text-sm text-slate-600">{row.model || row.sku || "Unknown model"}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {row.repeatCount > 1 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900">
                    Repeat repair ({row.repeatCount}×)
                  </span>
                )}
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {STATUS_LABEL[row.status]}
                </span>
              </div>
            </div>
            {row.relatedCaseNumbers.length > 0 && (
              <p className="mt-2 rounded-md bg-amber-50/80 px-2.5 py-1.5 text-xs text-amber-900">
                <span className="font-medium">Same physical unit — prior cases: </span>
                {row.relatedCaseNumbers.join(", ")}
              </p>
            )}
            <dl className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
              <div>SKU: {row.sku || "—"}</div>
              <div>Serial number: {row.serial || "—"}</div>
              <div>Opened: {row.openedOn || "—"}</div>
              <div>Day in warranty: {row.daysInWarranty ?? "—"}</div>
            </dl>
            <p className="mt-3 text-sm text-slate-800">
              <span className="font-medium">Defect: </span>
              {row.symptom || "—"}
            </p>
            <CaseMedia token={token} taskId={row.id} files={row.files} unavailable={mediaUnavailable} />

            {(row.status === "proposed" || row.status === "confirmed") && (
              <p className="mt-3 text-sm text-slate-700">
                Offer: {compLabel(row.compType)} · {money(row.amount)}
                {row.note ? ` · ${row.note}` : ""}
              </p>
            )}
            {row.status === "rejected" && row.reason && (
              <p className="mt-3 text-sm text-slate-700">Rejection reason: {row.reason}</p>
            )}
            {row.status === "returned" && (
              <p className="mt-3 text-sm text-amber-800">
                This case was sent back. Choose the compensation again, or reject it with a reason.
                {row.reason ? ` Previous reason: ${row.reason}` : ""}
              </p>
            )}
            <ApprovalHistory token={token} row={row} />

            {(row.status === "waiting" || row.status === "returned") && (
              <div className="mt-4">
                {openId !== row.id ? (
                  <button
                    type="button"
                    className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white"
                    onClick={() => {
                      setOpenId(row.id);
                      setError(null);
                      setDecision("approved");
                      setAmount("");
                      setNote("");
                      setReason("");
                    }}
                  >
                    Decide
                  </button>
                ) : (
                  <form
                    className="space-y-3 rounded-md bg-slate-50 p-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void submit(row);
                    }}
                  >
                    <div className="flex flex-wrap gap-4 text-sm">
                      <label className="flex items-center gap-2">
                        <input type="radio" checked={decision === "approved"} onChange={() => setDecision("approved")} />
                        Approve compensation
                      </label>
                      <label className="flex items-center gap-2">
                        <input type="radio" checked={decision === "rejected"} onChange={() => setDecision("rejected")} />
                        Reject
                      </label>
                    </div>
                    {decision === "approved" ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block text-sm">
                          Compensation
                          <select
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-2"
                            value={compType}
                            onChange={(event) => {
                              const next = event.target.value as CompType;
                              setCompType(next);
                              if (next === "replacement") {
                                setAmount(row.replacementCost != null ? String(row.replacementCost) : "");
                              }
                            }}
                          >
                            {COMP_TYPES.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm">
                          Amount (THB)
                          <input
                            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 read-only:bg-slate-100"
                            inputMode="decimal"
                            value={amount}
                            readOnly={compType === "replacement" && row.replacementCost != null}
                            onChange={(event) => setAmount(event.target.value)}
                          />
                          {compType === "replacement" && (
                            <span className="mt-1 block text-xs text-slate-500">
                              {row.replacementCost != null
                                ? "Filled from the latest PO unit cost."
                                : "No purchase-order cost on file. Enter the replacement unit cost."}
                            </span>
                          )}
                          {compType === "spare_parts" && (
                            <span className="mt-1 block text-xs text-slate-500">Enter the spare-part price quoted by the factory.</span>
                          )}
                        </label>
                        <label className="block text-sm sm:col-span-2">
                          Note
                          <textarea
                            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2"
                            rows={3}
                            maxLength={2000}
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                          />
                        </label>
                      </div>
                    ) : (
                      <label className="block text-sm">
                        Reason
                        <textarea
                          className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2"
                          rows={3}
                          maxLength={2000}
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                        />
                      </label>
                    )}
                    {error && <p className="text-sm text-red-700">{error}</p>}
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                    >
                      {saving ? "Saving…" : "Submit decision"}
                    </button>
                  </form>
                )}
              </div>
            )}
          </article>
    );
  }
}

function ApprovalHistory({ token, row }: { token: string; row: BoardCase }) {
  const events: string[] = [];
  if (row.submittedAt) {
    const outcome =
      row.status === "rejected"
        ? "Rejected"
        : row.status === "returned"
          ? "Sent back"
          : row.status === "confirmed"
            ? "Approved and confirmed"
            : "Approved";
    const detail =
      row.status === "rejected"
        ? row.reason ?? ""
        : [compLabel(row.compType), money(row.amount), row.note ?? ""].filter((part) => part && part !== "—").join(" · ");
    events.push(`Submitted ${when(row.submittedAt)} — ${outcome}${detail ? ` — ${detail}` : ""}`);
  }
  if (row.updatedAt && row.updatedAt !== row.submittedAt) {
    events.push(`Updated ${when(row.updatedAt)}`);
  }
  if (row.recordedAt) {
    const detail = [compLabel(row.recordedCompType), money(row.recordedAmount), row.recordedNote ?? ""]
      .filter((part) => part && part !== "—")
      .join(" · ");
    events.push(`Recorded ${when(row.recordedAt)}${detail ? ` — ${detail}` : ""}`);
  }
  if (events.length === 0 && !row.poId) return null;
  return (
    <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Approval history</p>
      {events.length > 0 && (
        <ul className="mt-1 space-y-1">
          {events.map((event) => (
            <li key={event}>{event}</li>
          ))}
        </ul>
      )}
      {row.poId != null && (
        <p className="mt-1">
          <a
            className="font-medium text-blue-700 hover:underline"
            href={
              row.status === "proposed" ||
              row.status === "confirmed" ||
              row.status === "recorded"
                ? `/f/${token}/pos#po-${row.poId}`
                : `/f/${token}/rates#po-${row.poId}`
            }
          >
            Purchase order {row.poNumber || row.poId}
          </a>
          {row.poDate ? <span className="text-slate-500"> · {row.poDate}</span> : null}
        </p>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold">{value.toLocaleString("en-US")}</dd>
    </div>
  );
}

function CaseGroup({
  title,
  rows,
  render,
}: {
  title: string;
  rows: BoardCase[];
  render: (row: BoardCase) => ReactNode;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="mt-8 space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
      {rows.map((row) => render(row))}
    </section>
  );
}
