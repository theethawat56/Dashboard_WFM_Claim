import { COMP_TYPES } from "@/lib/compensation";

export type ApprovedPoCase = {
  id: string;
  taskNumber: string;
  sku: string;
  serial: string;
  openedOn: string | null;
  status: string;
  compType: string | null;
  amount: number | null;
  submittedAt: string | null;
  recordedAt: string | null;
};

export type ApprovedPoGroup = {
  poId: number | null;
  poNumber: string;
  poDate: string | null;
  cases: ApprovedPoCase[];
};

function money(amount: number | null): string {
  if (amount == null) return "—";
  return `${amount.toLocaleString("en-US")} THB`;
}

function compLabel(value: string | null): string {
  return COMP_TYPES.find((item) => item.value === value)?.label ?? value ?? "—";
}

function when(value: string | null): string {
  if (!value) return "—";
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value.slice(0, 16);
  return date.toLocaleDateString("en-GB", { timeZone: "Asia/Bangkok", dateStyle: "medium" });
}

const STATUS_LABEL: Record<string, string> = {
  proposed: "Approved — waiting for our review",
  confirmed: "Confirmed",
  recorded: "Recorded",
};

export function ApprovedPos({ token, groups }: { token: string; groups: ApprovedPoGroup[] }) {
  const total = groups.reduce((sum, group) => sum + group.cases.length, 0);
  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Purchase orders you approved</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
            These purchase orders include a claim your company approved, or a claim that has already been recorded.
            Open a case to see the full approval history.
          </p>
        </div>
        <p className="text-sm text-slate-700">
          <span className="font-semibold">{total.toLocaleString("en-US")}</span>
          <span className="text-slate-500"> {total === 1 ? "case" : "cases"}</span>
        </p>
      </div>

      {groups.length === 0 ? (
        <p className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-6 text-sm text-slate-600">
          No approved claims are linked to a purchase order yet.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {groups.map((group) => (
            <article
              key={group.poId ?? "unmatched"}
              id={group.poId != null ? `po-${group.poId}` : "po-unmatched"}
              className="scroll-mt-6 overflow-hidden rounded-lg border border-slate-200 bg-white target:ring-2 target:ring-slate-900"
            >
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <h3 className="font-mono text-sm font-semibold text-slate-950">
                    {group.poId == null ? "Not matched to a purchase order" : group.poNumber || `PO ${group.poId}`}
                  </h3>
                  {group.poDate ? <p className="text-xs text-slate-500">{group.poDate}</p> : null}
                </div>
                <p className="text-sm text-slate-500">
                  {group.cases.length.toLocaleString("en-US")} {group.cases.length === 1 ? "case" : "cases"}
                </p>
              </header>
              <ul className="divide-y divide-slate-100">
                {group.cases.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
                    <div>
                      <a className="font-medium text-blue-700 hover:underline" href={`/f/${token}#case-${item.id}`}>
                        {item.taskNumber}
                      </a>
                      <span className="ml-2 text-xs text-slate-500">{STATUS_LABEL[item.status] ?? item.status}</span>
                      <p className="text-xs text-slate-500">
                        {item.sku || "No SKU"}
                        {item.serial ? ` · ${item.serial}` : ""}
                        {item.openedOn ? ` · opened ${item.openedOn}` : ""}
                      </p>
                    </div>
                    <p className="text-slate-800">
                      {compLabel(item.compType)} · {money(item.amount)}
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {item.recordedAt ? `Recorded ${when(item.recordedAt)}` : item.submittedAt ? `Submitted ${when(item.submittedAt)}` : ""}
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
