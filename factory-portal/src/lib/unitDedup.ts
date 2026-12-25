const SKU_ALIAS: Record<string, string> = {
  ATB92116: "ATB092116",
  CTB092116: "ATB092116",
  ATB92053: "ATB092053",
  CTB014011: "ATB014011",
  CTB092037: "ATB092037",
  CTB092068: "ATB092068",
};

export function canonicalDedupSku(raw: string | null | undefined): string {
  const s = (raw ?? "").trim().toUpperCase();
  return SKU_ALIAS[s] ?? s;
}

/**
 * Extract the leading ASCII serial token (strips Thai admin notes appended after the serial)
 * and normalize to uppercase alphanumerics.
 */
export function normalizeSerialToken(raw: string | null | undefined): string {
  const first = (raw ?? "").trim().split(/\s+/)[0] ?? "";
  return first.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Real factory serial numbers are >= 15 alphanumeric characters and not an EAN-13 barcode (885...).
 * Shorter codes like R23H01ADS01, KH/GM24001E, FG2015ULB, NERJ15ULTRABK are often model/batch codes
 * typed by multiple distinct customers and must ONLY merge when customer_guid also matches.
 */
export function isRealFactorySerial(normSn: string): boolean {
  if (normSn.length < 15) return false;
  if (/^885\d{10}$/.test(normSn)) return false;
  if (/^(.)\1+$/.test(normSn)) return false;
  return true;
}

export interface UnitIdentifiable {
  id: string;
  taskNumber?: string | null;
  sku?: string | null;
  warrantyId?: string | null;
  customerGuid?: string | null;
  warrantySerial?: string | null;
  productSerial?: string | null;
}

/**
 * Groups tasks that belong to the exact same physical unit using 3-layer union-find:
 * 1. Same warranty_id (covers ~99.4% of WFM tasks; 1 registered unit = 1 warranty_id)
 * 2. Same customer_guid + normalized serial (>= 5 chars) + canonical SKU (catches re-registered same unit without merging shared model codes across different customers)
 * 3. Same real factory serial (>= 15 chars, non-EAN13) + canonical SKU (catches admin-opened cases under a different customer_guid for the same physical unit)
 */
export function groupByPhysicalUnit<T extends UnitIdentifiable>(items: T[]): T[][] {
  if (items.length <= 1) return items.map((item) => [item]);

  const parent = items.map((_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let cur = x;
    while (parent[cur] !== r) {
      const next = parent[cur];
      parent[cur] = r;
      cur = next;
    }
    return r;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byWid = new Map<string, number>();
  const byCustSnSku = new Map<string, number>();
  const byFactorySnSku = new Map<string, number>();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const wid = (item.warrantyId ?? "").trim();
    const cg = (item.customerGuid ?? "").trim();
    const sku = canonicalDedupSku(item.sku);
    const wsn = normalizeSerialToken(item.warrantySerial);
    const psn = normalizeSerialToken(item.productSerial);
    const sn = wsn.length >= 5 ? wsn : psn;

    if (wid) {
      const prev = byWid.get(wid);
      if (prev !== undefined) union(i, prev);
      else byWid.set(wid, i);
    }
    if (cg && sn.length >= 5 && sku) {
      const k = `${cg}::${sn}::${sku}`;
      const prev = byCustSnSku.get(k);
      if (prev !== undefined) union(i, prev);
      else byCustSnSku.set(k, i);
    }
    if (isRealFactorySerial(sn) && sku) {
      const k = `${sn}::${sku}`;
      const prev = byFactorySnSku.get(k);
      if (prev !== undefined) union(i, prev);
      else byFactorySnSku.set(k, i);
    }
  }

  const buckets = new Map<number, T[]>();
  for (let i = 0; i < items.length; i++) {
    const root = find(i);
    const arr = buckets.get(root);
    if (arr) arr.push(items[i]);
    else buckets.set(root, [items[i]]);
  }
  return [...buckets.values()];
}
