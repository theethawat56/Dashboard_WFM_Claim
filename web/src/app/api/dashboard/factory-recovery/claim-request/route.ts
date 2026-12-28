import { NextRequest, NextResponse } from "next/server";
import { upsertClaimRequest } from "@/lib/queries/factoryNegotiation";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      taskId?: string;
      taskNumber?: string;
      factoryId?: string | null;
      requestedCompType?: string | null;
      requestedAmount?: number | null;
      handledBy?: string | null;
      note?: string | null;
    };
    const taskId = String(body.taskId ?? "").trim();
    const taskNumber = String(body.taskNumber ?? "").trim();
    if (!taskId || !taskNumber) {
      return NextResponse.json(
        { error: "ข้อมูลเคสไม่ครบ (taskId, taskNumber)" },
        { status: 400 }
      );
    }
    const entry = await upsertClaimRequest({
      taskId,
      taskNumber,
      factoryId: body.factoryId ?? null,
      requestedCompType: body.requestedCompType ?? null,
      requestedAmount:
        body.requestedAmount === null || body.requestedAmount === undefined
          ? null
          : Number(body.requestedAmount),
      handledBy: body.handledBy ?? null,
      note: body.note ?? null,
    });
    return NextResponse.json({ ok: true, entry });
  } catch (error) {
    console.error("[api/dashboard/factory-recovery/claim-request]", error);
    return NextResponse.json({ error: "บันทึกเป้าหมายการขอเคลมไม่สำเร็จ" }, { status: 500 });
  }
}
