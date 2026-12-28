import { NextRequest, NextResponse } from "next/server";
import { addFollowUp } from "@/lib/queries/factoryNegotiation";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      taskId?: string;
      taskNumber?: string;
      factoryId?: string;
      channel?: string;
      outcome?: string | null;
      note?: string | null;
      loggedBy?: string | null;
    };
    const taskId = String(body.taskId ?? "").trim();
    const taskNumber = String(body.taskNumber ?? "").trim();
    const factoryId = String(body.factoryId ?? "").trim();
    if (!taskId || !taskNumber || !factoryId) {
      return NextResponse.json(
        { error: "ข้อมูลเคสไม่ครบ (taskId, taskNumber, factoryId)" },
        { status: 400 }
      );
    }
    const entry = await addFollowUp({
      taskId,
      taskNumber,
      factoryId,
      channel: body.channel,
      outcome: body.outcome ?? null,
      note: body.note ?? null,
      loggedBy: body.loggedBy ?? null,
    });
    return NextResponse.json({ ok: true, entry });
  } catch (error) {
    console.error("[api/dashboard/factory-recovery/follow-up]", error);
    return NextResponse.json({ error: "บันทึกการตามงานไม่สำเร็จ" }, { status: 500 });
  }
}
