import type { SaleStatus } from "@/lib/types";

/**
 * KOMİSYON KOVALARI — TEK TANIM. Satıcı paneli, Ortaklık merkezi ve Kazançlarım aynı satış için
 * farklı "bekleyen" tutarlar gösteriyordu (biri pending'i sayıyor, biri anlaşmazlığı, biri yalnız
 * approved+seller_paid). Artık hepsi buradan okur:
 *
 *  • open       — henüz kapanmamış, ödenmesi beklenen: pending · return_pending · approved · seller_paid
 *  • collectable— open'ın onaylı alt kümesi (iade süresi geçti, ödeme yapılabilir): approved · seller_paid
 *  • disputed   — anlaşmazlıkta; açık tutara katılmaz ama ayrıca gösterilir
 *  • paid       — kesinleşti (ortak "ödemeyi aldım" dedi)
 *  • cancelled  — hiçbir toplamda sayılmaz (kazanç, grafik, en çok kazandıran DAHİL)
 *
 * Not: uygulamadaki Kazançlarım RPC'si (mobile_partner_earnings) "Onaylı / ödeme bekleyen"
 * kutusunda `collectable` ile aynı kümeyi kullanır; etiketi de bunu söyler.
 */
export type CommissionBucket = "open" | "disputed" | "paid" | "cancelled";

export function commissionBucket(status: SaleStatus): CommissionBucket {
  if (status === "paid") return "paid";
  if (status === "cancelled") return "cancelled";
  if (status === "disputed") return "disputed";
  return "open";
}

type WithStatus = { status: SaleStatus };

/** İptal edilmemiş (kazanç/ciro toplamlarına giren) satış. */
export const isCountedSale = (s: WithStatus) => s.status !== "cancelled";
/** Ödenmesi beklenen (açık) komisyon: iptal, anlaşmazlık ve ödenmiş HARİÇ. */
export const isOpenSale = (s: WithStatus) => commissionBucket(s.status) === "open";
/** Onaylı ve tahsil edilebilir: iade süresi geçmiş, ödeme yapılabilir/yapıldı-onay bekliyor. */
export const isCollectableSale = (s: WithStatus) => s.status === "approved" || s.status === "seller_paid";
export const isPaidSale = (s: WithStatus) => s.status === "paid";
export const isDisputedSale = (s: WithStatus) => s.status === "disputed";

export function sumBy<T>(rows: T[], pick: (row: T) => number): number {
  let total = 0;
  for (const row of rows) total += pick(row) || 0;
  return total;
}
