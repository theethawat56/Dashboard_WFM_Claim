import { notFound } from "next/navigation";
import { ApprovedPos, type ApprovedPoGroup } from "@/components/ApprovedPos";
import { listFactoryCases, type PortalCase } from "@/lib/cases";
import { factoryByToken } from "@/lib/factories";

export const dynamic = "force-dynamic";

function isApproved(row: PortalCase): boolean {
  if (row.status === "rejected" || row.status === "returned" || row.status === "waiting") return false;
  return row.status === "proposed" || row.status === "confirmed" || row.status === "recorded" || row.recordedAt != null;
}

export default async function ApprovedPosPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const factory = await factoryByToken(token);
  if (!factory) notFound();

  const cases = (await listFactoryCases(factory.id)).filter(isApproved);
  const grouped = new Map<string, ApprovedPoGroup>();
  for (const row of cases) {
    const key = row.poId == null ? "unmatched" : String(row.poId);
    const existing = grouped.get(key);
    const item = {
      id: row.id,
      taskNumber: row.taskNumber,
      sku: row.sku,
      serial: row.serial,
      openedOn: row.openedOn,
      status: row.status,
      compType: row.compType,
      amount: row.amount,
      submittedAt: row.submittedAt,
      recordedAt: row.recordedAt,
    };
    if (existing) {
      existing.cases.push(item);
    } else {
      grouped.set(key, {
        poId: row.poId,
        poNumber: row.poNumber ?? "",
        poDate: row.poDate,
        cases: [item],
      });
    }
  }

  const groups = [...grouped.values()]
    .map((group) => ({
      ...group,
      cases: group.cases.sort((a, b) => (b.recordedAt || b.submittedAt || "").localeCompare(a.recordedAt || a.submittedAt || "") || b.taskNumber.localeCompare(a.taskNumber)),
    }))
    .sort((a, b) => {
      if (a.poId == null) return 1;
      if (b.poId == null) return -1;
      return (b.poDate ?? "").localeCompare(a.poDate ?? "") || a.poNumber.localeCompare(b.poNumber);
    });

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <a href={`/f/${token}`} className="text-sm font-medium text-blue-700 hover:underline">
        Back to cases
      </a>
      <p className="mt-4 text-sm font-medium text-slate-500">Warranty claim portal</p>
      <h1 className="mt-1 text-2xl font-semibold text-slate-950">{factory.name}</h1>
      <ApprovedPos token={token} groups={groups} />
    </div>
  );
}
