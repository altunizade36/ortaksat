/**
 * PANEL KİTİ — hesap ekranlarının (İlanlarım, Mağazam, Ortak Satışlarım, Kazançlarım…) ortak, sade yapı
 * taşları. 2026-12-05 yeniden tasarımında eklendi: ekranlar her biri kendi kalın kutu/ikon-karosu/dev
 * butonunu çiziyordu ("yapay zekâ yapmış" görüntüsü). Kural: az renk, ince çizgi, sıfır değer gösterme,
 * eylem = küçük düğme; vurgu yalnız birincil eylemde.
 */
import { useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@/components/icons";
import { colors } from "@/components/colors";
import { translateCopy, useLanguage } from "@/lib/i18n";

type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

/** Sayfa başlığındaki eylem: birincil (dolu) ya da ikincil (çerçeveli, küçük). */
export function HeaderAction({ icon, label, onPress, primary, testID }: { icon: IconName; label: string; onPress: () => void; primary?: boolean; testID?: string }) {
  const { language } = useLanguage();
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      accessibilityRole="button"
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: primary ? (pressed || hover ? colors.primaryDark : colors.primary) : pressed || hover ? colors.surfaceAlt : colors.surface,
        borderColor: primary ? "transparent" : colors.line,
        borderRadius: 10,
        borderWidth: 1,
        flexDirection: "row",
        gap: 6,
        height: 38,
        paddingHorizontal: primary ? 15 : 12
      })}
    >
      <MaterialCommunityIcons name={icon} size={16} color={primary ? "#FFFFFF" : colors.primaryDark} />
      <Text numberOfLines={1} style={{ color: primary ? "#FFFFFF" : colors.ink, fontSize: 13, fontWeight: primary ? "900" : "700" }}>{translateCopy(label, language)}</Text>
    </Pressable>
  );
}

/** İnce rakam şeridinin bir hücresi. Dar ekranda 2 sütun, genişte eşit bölünür; aralarında ince çizgi. */
export function StripStat({ label, value, hint, warn, hintWarn, first, wide }: { label: string; value: string; hint?: string; warn?: boolean; hintWarn?: boolean; first?: boolean; wide?: boolean }) {
  const { language } = useLanguage();
  return (
    <View
      style={{
        borderLeftColor: colors.line,
        borderLeftWidth: wide && !first ? 1 : 0,
        flexBasis: wide ? 0 : "50%",
        flexGrow: 1,
        gap: 2,
        minWidth: wide ? 150 : 0,
        paddingHorizontal: wide ? 18 : 14,
        paddingVertical: wide ? 14 : 11
      }}
    >
      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy(label, language)}</Text>
      <Text numberOfLines={1} style={{ color: warn ? "#B54708" : colors.ink, fontSize: wide ? 22 : 19, fontVariant: ["tabular-nums"], fontWeight: "900", letterSpacing: -0.3 }}>{value}</Text>
      {hint ? <Text numberOfLines={1} style={{ color: hintWarn ? "#B54708" : colors.subtle, fontSize: 11.5, fontWeight: hintWarn ? "800" : "600" }}>{hint}</Text> : null}
    </View>
  );
}

/** Durum sekmesi (Tümü 6 / Yayında 3 …): hap biçimli, seçili olan koyu. */
export function StatusTab({ label, count, active, onPress }: { label: string; count?: number; active?: boolean; onPress: () => void }) {
  const { language } = useLanguage();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!active }}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: active ? colors.ink : pressed ? colors.surfaceAlt : colors.surface,
        borderColor: active ? colors.ink : colors.line,
        borderRadius: 999,
        borderWidth: 1,
        flexDirection: "row",
        gap: 6,
        height: 34,
        paddingHorizontal: 13
      })}
    >
      <Text style={{ color: active ? "#FFFFFF" : colors.ink, fontSize: 13, fontWeight: active ? "800" : "700" }}>{translateCopy(label, language)}</Text>
      {typeof count === "number" ? <Text style={{ color: active ? "rgba(255,255,255,0.75)" : colors.subtle, fontSize: 12, fontVariant: ["tabular-nums"], fontWeight: "800" }}>{count}</Text> : null}
    </Pressable>
  );
}

/** Kartta kısa olgu: küçük gri simge + metin (uyarıda turuncu). */
export function Fact({ icon, text, warn }: { icon: IconName; text: string; warn?: boolean }) {
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
      <MaterialCommunityIcons name={icon} size={14} color={warn ? "#B54708" : colors.subtle} />
      <Text style={{ color: warn ? "#B54708" : colors.muted, fontSize: 12, fontWeight: warn ? "800" : "600" }}>{text}</Text>
    </View>
  );
}

/** Kart altındaki eylem şeridinin düğmesi: metin + simge, arka plansız; üzerine gelince hafif zemin. */
export function RowAction({ icon, label, onPress, danger, emphasized }: { icon: IconName; label: string; onPress: () => void; danger?: boolean; emphasized?: boolean }) {
  const { language } = useLanguage();
  const [hover, setHover] = useState(false);
  const tint = danger ? colors.accent : emphasized ? colors.primary : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      accessibilityRole="button"
      hitSlop={4}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: pressed || hover ? (danger ? colors.accentSoft : colors.surface) : "transparent",
        borderRadius: 8,
        flexDirection: "row",
        gap: 5,
        minHeight: Platform.OS === "web" ? 34 : 40,
        paddingHorizontal: 9
      })}
    >
      <MaterialCommunityIcons name={icon} size={16} color={danger ? colors.accent : emphasized ? colors.primary : colors.muted} />
      <Text numberOfLines={1} style={{ color: tint, fontSize: 12.5, fontWeight: emphasized ? "800" : "700" }}>{translateCopy(label, language)}</Text>
    </Pressable>
  );
}

const STATUS_LOOK: Record<string, { label: string; fg: string; bg: string }> = {
  active: { label: "Yayında", fg: "#0F7A3D", bg: "#E7F6EC" },
  soldOut: { label: "Tükendi", fg: "#B42318", bg: "#FDECEA" },
  pending_review: { label: "İncelemede", fg: "#1D4ED8", bg: "#E8EFFE" },
  draft: { label: "Taslak", fg: "#475467", bg: "#F2F4F7" },
  paused: { label: "Pasif", fg: "#475467", bg: "#F2F4F7" },
  sold: { label: "Satıldı", fg: "#6941C6", bg: "#F1ECFD" },
  expired: { label: "Süresi doldu", fg: "#B54708", bg: "#FEF3E2" },
  rejected: { label: "Reddedildi", fg: "#B42318", bg: "#FDECEA" },
  archived: { label: "Arşivde", fg: "#475467", bg: "#F2F4F7" }
};

/** İlan durumu rozeti: küçük, yumuşak zeminli; her durum kendi rengiyle. */
export function ListingStatusBadge({ status, soldOut }: { status: string; soldOut?: boolean }) {
  const { language } = useLanguage();
  const look = STATUS_LOOK[soldOut ? "soldOut" : status] ?? { label: status, fg: colors.muted, bg: colors.surfaceAlt };
  return (
    <View style={{ alignItems: "center", backgroundColor: look.bg, borderRadius: 6, flexDirection: "row", gap: 5, paddingHorizontal: 8, paddingVertical: 3 }}>
      <View style={{ backgroundColor: look.fg, borderRadius: 999, height: 6, width: 6 }} />
      <Text numberOfLines={1} style={{ color: look.fg, fontSize: 11.5, fontWeight: "800" }}>{translateCopy(look.label, language)}</Text>
    </View>
  );
}

/** Bölüm etiketi: küçük, büyük harfli, gri (dev başlık yerine); sağda isteğe bağlı sayı. */
export function PanelLabel({ title, count, hint }: { title: string; count?: number; hint?: string }) {
  const { language } = useLanguage();
  return (
    <View style={{ gap: 2 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
        <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800", letterSpacing: 0.4, textTransform: "uppercase" }}>{translateCopy(title, language)}</Text>
        {typeof count === "number" && count > 0 ? (
          <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 }}>
            <Text style={{ color: colors.muted, fontSize: 11, fontVariant: ["tabular-nums"], fontWeight: "800" }}>{count}</Text>
          </View>
        ) : null}
      </View>
      {hint ? <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>{translateCopy(hint, language)}</Text> : null}
    </View>
  );
}

/** Kısa durum notu: simge + metin, yumuşak zemin (onaylandı/bekleniyor/uyarı). */
export function InlineNote({ icon, text, tone = "muted" }: { icon: IconName; text: string; tone?: "success" | "warning" | "info" | "muted" }) {
  const { language } = useLanguage();
  const look = tone === "success" ? { fg: "#0F7A3D", bg: "#E7F6EC" } : tone === "warning" ? { fg: "#B54708", bg: "#FEF3E2" } : tone === "info" ? { fg: "#1D4ED8", bg: "#E8EFFE" } : { fg: colors.muted, bg: colors.surfaceAlt };
  return (
    <View style={{ alignItems: "center", alignSelf: "flex-start", backgroundColor: look.bg, borderRadius: 8, flexDirection: "row", gap: 6, maxWidth: "100%", paddingHorizontal: 9, paddingVertical: 5 }}>
      <MaterialCommunityIcons name={icon} size={14} color={look.fg} />
      <Text style={{ color: look.fg, flexShrink: 1, fontSize: 12, fontWeight: "700", lineHeight: 16 }}>{translateCopy(text, language)}</Text>
    </View>
  );
}

/** Küçük düğme (satır içi kararlar için): birincil dolu, diğerleri çerçeveli. */
export function SmallButton({ icon, label, onPress, primary, danger }: { icon?: IconName; label: string; onPress: () => void; primary?: boolean; danger?: boolean }) {
  const { language } = useLanguage();
  const [hover, setHover] = useState(false);
  const fg = primary ? "#FFFFFF" : danger ? colors.accent : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      accessibilityRole="button"
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: primary ? (pressed || hover ? colors.primaryDark : colors.primary) : pressed || hover ? colors.surfaceAlt : colors.surface,
        borderColor: primary ? "transparent" : danger ? "#F5C2BD" : colors.line,
        borderRadius: 9,
        borderWidth: 1,
        flexDirection: "row",
        gap: 5,
        minHeight: Platform.OS === "web" ? 34 : 40,
        paddingHorizontal: 11
      })}
    >
      {icon ? <MaterialCommunityIcons name={icon} size={15} color={primary ? "#FFFFFF" : danger ? colors.accent : colors.primaryDark} /> : null}
      <Text numberOfLines={1} style={{ color: fg, fontSize: 12.5, fontWeight: primary ? "900" : "700" }}>{translateCopy(label, language)}</Text>
    </Pressable>
  );
}
