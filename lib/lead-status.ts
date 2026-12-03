import type { LeadStatus } from "@/lib/types";

/**
 * Müşteri (lead) aşamaları — TEK KAYNAK (eskiden her ekran kendi etiketini yazıyordu: "İletişimde" / "Arandı" /
 * "İlk görüşme yapıldı"). Akış: bulundu → ilk görüşme → randevu → teklif verildi → satın almaya hazır → satış / vazgeçti.
 * "converted" yalnız satış kaydıyla (record_sale) gelir; elle seçilmez.
 */
export const LEAD_LABELS: Record<LeadStatus, string> = {
  new: "Müşteri bulundu",
  contacted: "İlk görüşme yapıldı",
  appointment: "Randevu alındı",
  offer_made: "Teklif verildi",
  interested: "Satın almaya hazır",
  converted: "Satışa döndü",
  lost: "Vazgeçti"
};

/** Elle işaretlenebilen aşamalar (sırasıyla). */
export const LEAD_MANUAL_STEPS: LeadStatus[] = ["contacted", "appointment", "offer_made", "interested", "lost"];

/** Bir sonraki mantıklı aşamalar: geri gidilmez (vazgeçti hariç her zaman seçilebilir). */
export function nextLeadSteps(current: LeadStatus): LeadStatus[] {
  if (current === "converted") return [];
  const order: LeadStatus[] = ["new", "contacted", "appointment", "offer_made", "interested"];
  const at = order.indexOf(current);
  const forward = LEAD_MANUAL_STEPS.filter((s) => s !== "lost" && order.indexOf(s) > at);
  return current === "lost" ? ["contacted"] : [...forward, "lost"];
}

export function leadLabel(status: LeadStatus | string | undefined | null): string {
  return (status && LEAD_LABELS[status as LeadStatus]) || LEAD_LABELS.new;
}
