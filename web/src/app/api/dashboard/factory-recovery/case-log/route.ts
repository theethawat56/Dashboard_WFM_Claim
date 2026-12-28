import { NextRequest, NextResponse } from "next/server";
import { getCaseNegotiationLog } from "@/lib/queries/factoryNegotiation";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const taskId = (req.nextUrl.searchParams.get("taskId") ?? "").trim();
    if (!taskId) {
      return NextResponse.json({ error: "ต้องระบุ taskId" }, { status: 400 });
    }
    const data = await getCaseNegotiationLog(taskId);
    return NextResponse.json(data);
  } catch (error) {
    console.error("[api/dashboard/factory-recovery/case-log]", error);
    return NextResponse.json(
      { error: "โหลดประวัติการต่อรองและตามงานไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
