import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { listFactoryCases, type PortalCase } from "@/lib/cases";
import { COMP_TYPES } from "@/lib/compensation";
import { factoryByToken } from "@/lib/factories";
import { translateMany } from "@/lib/translate";

export const dynamic = "force-dynamic";

const STATUS_LABEL = {
  waiting: "Needs your decision",
  returned: "Sent back",
  proposed: "Waiting for review",
  rejected: "Rejection waiting for review",
  confirmed: "Confirmed",
  recorded: "Recorded",
} as const;

const COLS = [
  "Case no.",
  "Repeat count",
  "Related cases",
  "Model",
  "SKU",
  "Serial number",
  "Defect",
  "Opened",
  "Day in warranty",
  "Status",
  "Compensation",
  "Amount (THB)",
  "Note",
  "Rejection reason",
  "Submitted",
  "Updated",
  "Recorded at",
  "Recorded compensation",
  "Recorded amount (THB)",
  "Recorded note",
  "PO number",
  "PO date",
];

function byNewest(a: PortalCase, b: PortalCase): number {
  const oa = a.openedOn ?? "";
  const ob = b.openedOn ?? "";
  if (oa !== ob) return ob.localeCompare(oa);
  return b.taskNumber.localeCompare(a.taskNumber);
}

function isHistory(row: PortalCase): boolean {
  return row.status === "confirmed" || row.status === "recorded" || row.recordedAt != null;
}

function makeSheet(rows: Record<string, unknown>[]): XLSX.WorkSheet {
  const ws = XLSX.utils.json_to_sheet(rows, { header: COLS });
  ws["!cols"] = [
    { wch: 16 },
    { wch: 13 },
    { wch: 30 },
    { wch: 26 },
    { wch: 12 },
    { wch: 26 },
    { wch: 52 },
    { wch: 12 },
    { wch: 15 },
    { wch: 22 },
    { wch: 16 },
    { wch: 14 },
    { wch: 24 },
    { wch: 22 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 24 },
    { wch: 20 },
    { wch: 12 },
  ];
  return ws;
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const factory = await factoryByToken(token);
  if (!factory) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const cases = await listFactoryCases(factory.id);
  const english = await translateMany(cases.map((row) => row.symptomOriginal));

  const openCases = cases.filter((row) => !isHistory(row)).sort(byNewest);
  const historyCases = cases.filter((row) => isHistory(row)).sort(byNewest);
  const ordered = [...openCases, ...historyCases];

  const toRow = (row: PortalCase): Record<string, unknown> => ({
    "Case no.": row.taskNumber,
    "Repeat count": row.repeatCount,
    "Related cases": row.relatedCaseNumbers.join(", "),
    Model: row.model,
    SKU: row.sku,
    "Serial number": row.serial,
    Defect: english.get(row.symptomOriginal) ?? row.symptomOriginal,
    Opened: row.openedOn ?? "",
    "Day in warranty": row.daysInWarranty ?? "",
    Status: STATUS_LABEL[row.status],
    Compensation: COMP_TYPES.find((item) => item.value === row.compType)?.label ?? "",
    "Amount (THB)": row.amount ?? "",
    Note: row.note ?? "",
    "Rejection reason": row.reason ?? "",
    Submitted: row.submittedAt ?? "",
    Updated: row.updatedAt ?? "",
    "Recorded at": row.recordedAt ?? "",
    "Recorded compensation": COMP_TYPES.find((item) => item.value === row.recordedCompType)?.label ?? "",
    "Recorded amount (THB)": row.recordedAmount ?? "",
    "Recorded note": row.recordedNote ?? "",
    "PO number": row.poNumber ?? "",
    "PO date": row.poDate ?? "",
  });

  const bySku = new Map<
    string,
    { SKU: string; Model: string; "Unique Units": number; "Needs Decision": number; "History / Recorded": number; "Total Repeat Cases": number }
  >();
  for (const c of ordered) {
    const key = c.sku || "UNKNOWN";
    const cur = bySku.get(key) ?? {
      SKU: key,
      Model: c.model || key,
      "Unique Units": 0,
      "Needs Decision": 0,
      "History / Recorded": 0,
      "Total Repeat Cases": 0,
    };
    cur["Unique Units"] += 1;
    if (isHistory(c)) cur["History / Recorded"] += 1;
    else cur["Needs Decision"] += 1;
    cur["Total Repeat Cases"] += c.repeatCount;
    bySku.set(key, cur);
  }
  const summaryRows = [
    {
      SKU: "TOTAL (UNIQUE UNITS)",
      Model: factory.name,
      "Unique Units": ordered.length,
      "Needs Decision": openCases.length,
      "History / Recorded": historyCases.length,
      "Total Repeat Cases": ordered.reduce((s, c) => s + c.repeatCount, 0),
    },
    ...[...bySku.values()].sort((a, b) => b["Unique Units"] - a["Unique Units"]),
  ];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, makeSheet(ordered.map(toRow)), `All Units (${ordered.length})`);
  XLSX.utils.book_append_sheet(book, makeSheet(openCases.map(toRow)), `Needs Decision (${openCases.length})`);
  XLSX.utils.book_append_sheet(book, makeSheet(historyCases.map(toRow)), `History (${historyCases.length})`);
  const sumSheet = XLSX.utils.json_to_sheet(summaryRows);
  sumSheet["!cols"] = [{ wch: 22 }, { wch: 44 }, { wch: 14 }, { wch: 16 }, { wch: 18 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(book, sumSheet, "Summary");

  const output = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;

  return new NextResponse(new Uint8Array(output), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="factory-claims-${factory.id}-unique.xlsx"`,
    },
  });
}
