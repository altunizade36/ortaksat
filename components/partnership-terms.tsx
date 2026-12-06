import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { MobileCard, mobile, ms } from "@/components/mobile/ui";
import { moneyIn } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { showToast } from "@/lib/toast";
import type { Partnership } from "@/lib/types";

/**
 * ORTAKLIK SÜRESİ + ŞART GEÇMİŞİ (2026-12-06) — web + uygulama ortak (ortaklık detayı "Ortaklık Koşulları").
 * Süre: yalnız satıcı belirler/uzatır/kaldırır (sunucu set_partnership_end; ortak değiştiremez). Süre dolunca gece görevi
 * ortaklığı "tamamlandı" yapar, 3 gün kala iki tarafa hatırlatma gider.
 * Geçmiş: sunucu tetikleyicisinin yazdığı gerçek kayıt (partnership_terms_history); özellikten önceki olaylar görünmez.
 */
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
function dateLabel(iso: string | null | undefined, withYear = true) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ""}`;
}
function daysLeft(iso: string) {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

/** Ortaklık kartlarında küçük süre etiketi ("12 gün kaldı"); süresiz ortaklıkta hiçbir şey çizmez. */
export function PartnershipEndsTag({ endsAt }: { endsAt?: string | null }) {
  if (!endsAt) return null;
  const left = daysLeft(endsAt);
  const soon = left <= 7;
  const text = left > 0 ? `${left} gün kaldı` : "Süresi doldu";
  return (
    <View accessibilityLabel={`Ortaklık süresi: ${text}`} style={{ alignItems: "center", backgroundColor: soon ? "#FEF3E2" : "#EEF2FB", borderRadius: 6, flexDirection: "row", gap: 3, paddingHorizontal: 7, paddingVertical: 2 }}>
      <Icon name="timer-sand" size={11} color={soon ? "#B54708" : "#1D4ED8"} />
      <Text style={{ color: soon ? "#B54708" : "#1D4ED8", fontSize: 11, fontWeight: "800" }}>{text}</Text>
    </View>
  );
}

export function PartnershipDuration({ partnership, owner }: { partnership: Partnership; owner: boolean }) {
  const [endsAt, setEndsAt] = useState<string | null>(partnership.endsAt ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { setEndsAt(partnership.endsAt ?? null); }, [partnership.endsAt]);
  const live = partnership.status === "active" || partnership.status === "pending";
  if (!live && !endsAt) return null;

  async function apply(key: string, mode: "set" | "extend" | "clear", days?: number) {
    if (busy || !supabase) return;
    setBusy(key);
    const { data, error } = await supabase.rpc("set_partnership_end", { p_partnership: partnership.id, p_mode: mode, p_days: days ?? null });
    setBusy(null);
    const r = (data ?? {}) as { ok?: boolean; ends_at?: string | null; error?: string };
    if (error || !r.ok) { showToast("Süre güncellenemedi. Tekrar dene."); return; }
    setEndsAt(r.ends_at ?? null);
    showToast(mode === "clear" ? "Ortaklık artık süresiz." : mode === "extend" ? "Süre uzatıldı; ortağa bildirildi." : "Süre belirlendi; ortağa bildirildi.");
  }

  const left = endsAt ? daysLeft(endsAt) : null;
  const soon = left !== null && left <= 7;
  return (
    <MobileCard>
      <View style={[ms.row, { justifyContent: "space-between" }]}>
        <Text style={ms.section}>Ortaklık süresi</Text>
        <Text style={{ color: soon ? "#B54708" : mobile.muted, fontSize: 13, fontWeight: "800" }}>
          {endsAt ? (left !== null && left > 0 ? `${left} gün kaldı` : "Süresi doldu") : "Süresiz"}
        </Text>
      </View>
      <Text style={ms.muted}>
        {endsAt
          ? `${dateLabel(endsAt)} tarihine kadar geçerli. Süre dolunca ortaklık tamamlanır; önceki satışlar ve komisyonlar kayıtlı kalır.`
          : owner ? "Bu ortaklığın bitiş tarihi yok. İstersen bir süre belirleyebilirsin; ortağına bildirilir." : "Satıcı bir bitiş tarihi belirlemedi; ortaklık süresiz."}
      </Text>
      {owner && live ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {endsAt ? (
            <>
              <Chip label={busy === "e30" ? "Uzatılıyor…" : "+30 gün uzat"} icon="calendar-plus" onPress={() => void apply("e30", "extend", 30)} disabled={!!busy} primary />
              <Chip label={busy === "e90" ? "Uzatılıyor…" : "+90 gün"} onPress={() => void apply("e90", "extend", 90)} disabled={!!busy} />
              <Chip label={busy === "clr" ? "Kaldırılıyor…" : "Süreyi kaldır"} onPress={() => void apply("clr", "clear")} disabled={!!busy} />
            </>
          ) : (
            [30, 60, 90].map((d) => <Chip key={d} label={busy === `s${d}` ? "Kaydediliyor…" : `${d} gün`} icon={d === 30 ? "calendar-clock" : undefined} onPress={() => void apply(`s${d}`, "set", d)} disabled={!!busy} />)
          )}
        </View>
      ) : null}
    </MobileCard>
  );
}

function Chip({ label, onPress, disabled, primary, icon }: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean; icon?: keyof typeof Icon.glyphMap }) {
  const fg = primary ? "#FFFFFF" : mobile.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ alignItems: "center", backgroundColor: primary ? (pressed ? mobile.darkTeal : mobile.teal) : pressed ? "#F2F4F7" : "#FFFFFF", borderColor: primary ? mobile.teal : "#D0D5DD", borderRadius: 8, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 36, opacity: disabled ? 0.55 : 1, paddingHorizontal: 12 })}>
      {icon ? <Icon name={icon} size={15} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: 13, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}

type TermsRow = { kind: string; detail: Record<string, unknown>; created_at: string; actor: "partner" | "seller" | "staff" | "system" };
const ACTOR: Record<TermsRow["actor"], string> = { partner: "Ortak", seller: "Satıcı", staff: "Yönetim", system: "Sistem" };

function rate(type: unknown, value: unknown, currency: string) {
  const v = Number(value);
  if (value == null || !Number.isFinite(v)) return "";
  return type === "fixed" ? moneyIn(v, currency as "TRY") : `%${v}`;
}
function describe(r: TermsRow, currency: string): { title: string; body: string; icon: keyof typeof Icon.glyphMap } {
  const d = r.detail;
  const base = rate(d.type, d.value, currency);
  switch (r.kind) {
    case "applied": {
      const proposed = d.proposed != null ? rate(d.type, d.proposed, currency) : "";
      return { icon: "send-outline", title: "Başvuru yapıldı", body: [base ? `İlan koşulu ${base}` : "", proposed ? `ortağın önerisi ${proposed}` : "", Number(d.tiers) > 0 ? `${d.tiers} kademeli oran` : "", Number(d.bonus) > 0 ? `ilk ${d.bonusQuota} satışa +${moneyIn(Number(d.bonus), currency as "TRY")} bonus` : ""].filter(Boolean).join(" · ") };
    }
    case "approved": {
      const ov = d.overrideValue != null ? rate(d.overrideType ?? d.type, d.overrideValue, currency) : "";
      return { icon: "check-decagram-outline", title: "Ortaklık onaylandı", body: ov ? `Bu ortağa özel oran: ${ov}` : base ? `Geçerli oran: ${base}` : "" };
    }
    case "rejected": return { icon: "close-circle-outline", title: "Başvuru reddedildi", body: String(d.reason ?? "") };
    case "reopened": return { icon: "restore", title: "Ortaklık yeniden açıldı", body: "" };
    case "ended": {
      const to = String(d.to ?? "");
      return { icon: "flag-checkered", title: to === "completed" ? "Ortaklık tamamlandı" : to === "blocked" ? "Ortaklık durduruldu" : "Ortaklık sonlandırıldı", body: "" };
    }
    case "override": {
      const from = d.from as { type?: string; value?: number } | undefined, to = d.to as { type?: string; value?: number } | undefined, b = d.base as { type?: string; value?: number } | undefined;
      const fromTxt = from?.value != null ? rate(from.type, from.value, currency) : rate(b?.type, b?.value, currency);
      const toTxt = to?.value != null ? rate(to.type, to.value, currency) : rate(b?.type, b?.value, currency);
      return { icon: "swap-horizontal", title: to?.value != null ? "Komisyon güncellendi" : "Özel oran kaldırıldı", body: fromTxt && toTxt ? `${fromTxt} → ${toTxt}` : "" };
    }
    case "end_date": {
      const to = d.to as string | null, from = d.from as string | null;
      return { icon: "calendar-clock", title: !to ? "Süre kaldırıldı" : from ? "Süre değişti" : "Süre belirlendi", body: to ? `${from ? `${dateLabel(from)} → ` : ""}${dateLabel(to)}` : "Ortaklık artık süresiz" };
    }
    default: return { icon: "information-outline", title: r.kind, body: "" };
  }
}

export function PartnershipTermsHistory({ partnershipId, currency }: { partnershipId: string; currency?: string }) {
  const [rows, setRows] = useState<TermsRow[] | null>(null);
  const load = useCallback(async () => {
    if (!supabase) { setRows([]); return; }
    const { data, error } = await supabase.rpc("partnership_terms_history", { p_partnership: partnershipId });
    setRows(error || !Array.isArray(data) ? [] : (data as TermsRow[]));
  }, [partnershipId]);
  useEffect(() => { void load(); }, [load]);
  if (!rows || rows.length === 0) return null;
  const cur = currency ?? "TRY";
  return (
    <MobileCard>
      <Text style={ms.section}>Pazarlık ve şart geçmişi</Text>
      <Text style={ms.muted}>Komisyon önerileri, onay, oran değişiklikleri ve süre — iki taraf da aynı kaydı görür.</Text>
      {rows.map((r, i) => {
        const x = describe(r, cur);
        return (
          <View key={`${r.created_at}:${i}`} style={{ alignItems: "flex-start", borderTopColor: mobile.line, borderTopWidth: i ? 1 : 0, flexDirection: "row", gap: 10, paddingTop: i ? 9 : 2 }}>
            <Icon name={x.icon} size={18} color="#5B6B82" style={{ marginTop: 1 }} />
            <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
              <Text style={{ color: mobile.ink, fontSize: 13.5, fontWeight: "700" }}>{x.title}</Text>
              {x.body ? <Text style={ms.muted}>{x.body}</Text> : null}
              <Text style={{ color: mobile.muted, fontSize: 11 }}>{`${ACTOR[r.actor] ?? ""} · ${dateLabel(r.created_at)}`}</Text>
            </View>
          </View>
        );
      })}
    </MobileCard>
  );
}
