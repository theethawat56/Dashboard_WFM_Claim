import { NextRequest, NextResponse } from "next/server";
import { getFactoryRecovery } from "@/lib/queries/factoryRecovery";
import type { RecoveryRange } from "@/types/factoryRecovery";

export const dynamic = "force-dynamic";

function parseRange(raw: string | null): RecoveryRange {
  if (raw === "2026" || raw === "90d" || raw === "30d") return raw;
  return "all";
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const range = parseRange(searchParams.get("range"));
    const data = await getFactoryRecovery(range);
    return NextResponse.json(data);
  } catch (e) {
    console.error("[api/dashboard/factory-recovery]", e);
    return NextResponse.json(
      { error: "โหลดข้อมูลผลเคลมจากโรงงานไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
