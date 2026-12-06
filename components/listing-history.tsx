import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { moneyIn } from "@/lib/format";
import { priceChangeWhen } from "@/lib/price-history";
import { supabase } from "@/lib/supabase";

/**
 * İLAN GEÇMİŞİ (2026-12-06) — web ilan sayfası + uygulama ilan detayı.
 * Sunucu tetikleyicisinin yazdığı GERÇEK değişiklikler (listing_change_history): fiyat, başlık, açıklama, fotoğraf,
 * stok, komisyon, konum, yayın durumu. Yalnız "yayına girdi" varsa (hiç değişiklik yoksa) HİÇBİR ŞEY çizmez.
 * Kapalı başlar; alıcı için güven sinyali ("bu ilan 3 kez güncellendi, fiyatı düştü").
 */
type Row = { kind: string; detail: Record<string, unknown>; changed_at: string };

function line(r: Row, currency: string): { icon: keyof typeof Icon.glyphMap; text: string } {
  const d = r.detail;
  const money = (v: unknown) => moneyIn(Number(v), currency);
  const rate = (x: unknown) => {
    const o = (x ?? {}) as { type?: string; value?: number };
    return o.value == null ? "" : o.type === "fixed" ? money(o.value) : `%${o.value}`;
  };
  switch (r.kind) {
    case "created": return { icon: "flag-outline", text: "İlan yayına girdi" };
    case "price": return { icon: Number(d.to) < Number(d.from) ? "tag-arrow-down-outline" : "tag-arrow-up-outline", text: `Fiyat ${money(d.from)} → ${money(d.to)}` };
    case "title": return { icon: "format-title", text: "Başlık güncellendi" };
    case "description": return { icon: "text-box-edit-outline", text: "Açıklama güncellendi" };
    case "photos": return { icon: "image-multiple-outline", text: Number(d.from) !== Number(d.to) ? `Fotoğraflar güncellendi (${d.from} → ${d.to})` : "Fotoğraflar güncellendi" };
    case "stock": return { icon: "package-variant-closed", text: `Stok ${d.from ?? "—"} → ${d.to ?? "—"}` };
    case "commission": {
      const a = rate(d.from), b = rate(d.to);
      return { icon: "percent-outline", text: a && b ? `Ortak komisyonu ${a} → ${b}` : "Ortak komisyonu güncellendi" };
    }
    case "location": return { icon: "map-marker-outline", text: "Konum güncellendi" };
    case "status": {
      const to = String(d.to);
      return { icon: to === "sold" ? "cart-check" : to === "paused" ? "pause-circle-outline" : "play-circle-outline", text: to === "sold" ? "Satıldı olarak işaretlendi" : to === "paused" ? "Yayına ara verildi" : "Yeniden yayına alındı" };
    }
    default: return { icon: "information-outline", text: "Güncellendi" };
  }
}

export function ListingHistory({ listingId, currency }: { listingId: string; currency?: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    setRows([]); setOpen(false);
    if (!supabase || !listingId) return;
    void Promise.resolve(supabase.rpc("listing_change_history", { p_listing: listingId }))
      .then(({ data, error }) => { if (alive && !error && Array.isArray(data)) setRows(data as Row[]); })
      .catch(() => { /* geçmiş zorunlu değil */ });
    return () => { alive = false; };
  }, [listingId]);

  const changes = rows.filter((r) => r.kind !== "created");
  if (changes.length === 0) return null;
  const cur = currency ?? "TRY";
  return (
    <View testID="listing-history" style={{ borderColor: colors.line, borderRadius: 10, borderWidth: 1, overflow: "hidden" }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? "#F5F8FD" : colors.surface, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 10 })}>
        <Icon name="history" size={17} color="#5B6B82" />
        <Text style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: "700" }}>
          İlan geçmişi
          <Text style={{ color: colors.muted, fontWeight: "600" }}>{` · ${changes.length} değişiklik · son ${priceChangeWhen(changes[0].changed_at)}`}</Text>
        </Text>
        <Icon name={open ? "chevron-up" : "chevron-down"} size={18} color="#5B6B82" />
      </Pressable>
      {open ? (
        <View style={{ backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1, paddingHorizontal: 12, paddingVertical: 6 }}>
          {rows.map((r, i) => {
            const x = line(r, cur);
            return (
              <View key={`${r.kind}:${r.changed_at}:${i}`} style={{ alignItems: "center", flexDirection: "row", gap: 10, paddingVertical: 6 }}>
                <Icon name={x.icon} size={16} color="#5B6B82" />
                <Text style={{ color: colors.ink, flex: 1, fontSize: 12.5 }}>{x.text}</Text>
                <Text style={{ color: colors.muted, fontSize: 11.5, fontVariant: ["tabular-nums"] }}>{priceChangeWhen(r.changed_at)}</Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
