import { NextRequest, NextResponse } from "next/server";
import { getPoQualityCases, getPoQualityData } from "@/lib/queries/poQuality";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const warrantyOnly = searchParams.get("warrantyOnly") !== "0";
    const poIdParam = searchParams.get("poId");

    if (poIdParam) {
      const poId = Number(poIdParam);
      if (!Number.isFinite(poId) || poId <= 0) {
        return NextResponse.json({ error: "Invalid poId" }, { status: 400 });
      }
      const sku = searchParams.get("sku") ?? undefined;
      const cases = await getPoQualityCases(poId, { sku, warrantyOnly });
      return NextResponse.json({ cases });
    }

    const year = searchParams.get("year") ?? undefined;
    const data = await getPoQualityData({ warrantyOnly, year });
    return NextResponse.json(data);
  } catch (e) {
    console.error("[api/dashboard/po-quality]", e);
    return NextResponse.json(
      { error: "โหลดข้อมูลคุณภาพล็อต PO ไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
