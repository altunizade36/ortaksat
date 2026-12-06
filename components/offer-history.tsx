import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { moneyIn } from "@/lib/format";
import { supabase } from "@/lib/supabase";

/**
 * PAZARLIK GEÇMİŞİ (2026-12-06) — web Tekliflerim + uygulama Teklifler ekranı.
 * Sunucu tetikleyicisinin yazdığı adımlar (offer_negotiation_history): teklif, karşı teklif, kabul, ret, geri çekme.
 * Aynı ilan + alıcı çiftinin tüm turları. Kapalı başlar; açılınca yüklenir. viewer = ekrana bakan taraf ("Sen" yazımı için).
 */
type Step = { offer_id: string; kind: string; actor: "buyer" | "seller"; amount: number | null; note: string | null; created_at: string };

const KIND: Record<string, { icon: keyof typeof Icon.glyphMap; tint: string }> = {
  offer: { icon: "hand-coin-outline", tint: "#B54708" },
  counter: { icon: "swap-horizontal", tint: "#1D4ED8" },
  accepted: { icon: "check-circle-outline", tint: "#0F7A3D" },
  rejected: { icon: "close-circle-outline", tint: "#B42318" },
  withdrawn: { icon: "undo", tint: "#667085" },
};

function label(s: Step, viewer: "buyer" | "seller") {
  const who = s.actor === viewer ? "Sen" : s.actor === "buyer" ? "Alıcı" : "Satıcı";
  switch (s.kind) {
    case "offer": return `${who} teklif verdi`;
    case "counter": return `${who} karşı teklif verdi`;
    case "accepted": return `${who} kabul etti`;
    case "rejected": return `${who} reddetti`;
    case "withdrawn": return `${who} teklifi geri çekti`;
    default: return who;
  }
}

function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function OfferHistory({ listingId, buyerId, currency, viewer, indent = 0 }: { listingId: string; buyerId: string; currency?: string; viewer: "buyer" | "seller"; indent?: number }) {
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [error, setError] = useState(false);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || steps || !supabase) return;
    setError(false);
    const { data, error: err } = await supabase.rpc("offer_negotiation_history", { p_listing: listingId, p_buyer: buyerId });
    if (err) { setError(true); return; }
    setSteps((data ?? []) as Step[]);
  };

  return (
    <View style={{ marginLeft: indent }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => void toggle()}
        style={{ alignItems: "center", alignSelf: "flex-start", flexDirection: "row", gap: 4, paddingVertical: 4 }}
      >
        <Icon name="history" size={14} color={colors.primary} />
        <Text style={{ color: colors.primary, fontSize: 12.5, fontWeight: "700" }}>Pazarlık geçmişi</Text>
        <Icon name={open ? "chevron-up" : "chevron-down"} size={14} color={colors.primary} />
      </Pressable>
      {open ? (
        <View style={{ borderLeftColor: "#D7DEEA", borderLeftWidth: 2, gap: 8, marginLeft: 6, marginTop: 4, paddingLeft: 12 }}>
          {error ? (
            <Text style={{ color: "#B42318", fontSize: 12.5 }}>Geçmiş yüklenemedi. Tekrar dene.</Text>
          ) : steps === null ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ alignSelf: "flex-start" }} />
          ) : steps.length === 0 ? (
            <Text style={{ color: colors.muted, fontSize: 12.5 }}>Kayıtlı adım yok.</Text>
          ) : (
            steps.map((s, i) => {
              const k = KIND[s.kind] ?? KIND.offer;
              return (
                <View key={`${s.offer_id}-${i}`} style={{ alignItems: "flex-start", flexDirection: "row", gap: 8 }}>
                  <Icon name={k.icon} size={16} color={k.tint} style={{ marginTop: 1 }} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>
                      {label(s, viewer)}
                      {s.amount != null && s.kind !== "withdrawn" ? <Text style={{ fontVariant: ["tabular-nums"], fontWeight: "900" }}> · {moneyIn(Number(s.amount), currency)}</Text> : null}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: 11.5 }}>{when(s.created_at)}</Text>
                    {s.note && s.kind === "offer" ? <Text numberOfLines={3} style={{ color: colors.muted, fontSize: 12, fontStyle: "italic" }}>“{s.note}”</Text> : null}
                  </View>
                </View>
              );
            })
          )}
        </View>
      ) : null}
    </View>
  );
}
