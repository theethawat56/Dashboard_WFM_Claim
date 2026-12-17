import type { Metadata } from "next";
import { getFactoryRecovery } from "@/lib/queries/factoryRecovery";
import { FactoryRecoveryClient } from "./_components/FactoryRecoveryClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "สรุปยอดขอเคลมโรงงาน & สิ่งที่ได้คืน — WFM Dashboard",
  description:
    "ติดตามยอดขอเคลมจากโรงงาน อัตราได้คืน (%) และรายละเอียดประเภทการชดเชยที่ได้รับจริง",
};

export default async function FactoryRecoveryPage() {
  const initialData = await getFactoryRecovery("all");
  return <FactoryRecoveryClient initialData={initialData} />;
}
