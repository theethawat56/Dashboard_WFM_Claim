import type { Metadata } from "next";
import { PoQualityClient } from "./_components/PoQualityClient";

export const metadata: Metadata = {
  title: "คุณภาพสินค้าตามล็อต PO | WFM Dashboard",
  description: "Claim Rate แยกรายใบสั่งซื้อ (PO) เพื่อประเมินคุณภาพสินค้าแต่ละล็อตนำเข้า",
};

export default function PoQualityPage() {
  return <PoQualityClient />;
}
